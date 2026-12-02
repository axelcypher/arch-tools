import { useEffect, useId, useRef, useState } from 'react';
import type { Absatz, Formattext, Lauf } from '../../format/rtf';
import { gleicherText } from '../../format/rtf';
import { entwurfSetzen, useEntwurfAufraeumen } from '../eingaben';

/**
 * Langtext bearbeiten: Absätze mit fett, kursiv, unterstrichen und Aufzählungen – das, was die LV-Datei
 * aufnehmen kann. Übernommen wird beim Verlassen des Felds (ein Schritt im Verlauf).
 */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>').replace(/\t/g, '&emsp;');

function laufHtml(l: Lauf): string {
  let t = esc(l.text);
  if (l.unterstrichen) t = `<u>${t}</u>`;
  if (l.kursiv) t = `<i>${t}</i>`;
  if (l.fett) t = `<b>${t}</b>`;
  return t;
}

export function alsHtml(f: Formattext): string {
  let out = '';
  let liste: 'ul' | 'ol' | null = null;
  for (const a of f) {
    const art = a.liste === 'punkt' ? 'ul' : a.liste === 'nummer' ? 'ol' : null;
    if (liste && art !== liste) {
      out += `</${liste}>`;
      liste = null;
    }
    const inhalt = a.laeufe.map(laufHtml).join('') || '<br>';
    if (art) {
      if (!liste) {
        out += `<${art}>`;
        liste = art;
      }
      out += `<li>${inhalt}</li>`;
    } else out += `<p>${inhalt}</p>`;
  }
  if (liste) out += `</${liste}>`;
  return out || '<p><br></p>';
}

/** HTML aus dem Editor zurück in Absätze */
export function ausHtml(wurzel: HTMLElement): Formattext {
  const absaetze: Absatz[] = [];
  const laeufe = (el: Node, art: { fett?: boolean; kursiv?: boolean; unterstrichen?: boolean }, out: Lauf[]) => {
    for (const k of Array.from(el.childNodes)) {
      if (k.nodeType === 3) {
        const t = (k.textContent ?? '').replace(/ /g, '\t').replace(/ /g, ' ');
        if (t) out.push({ text: t, ...(art.fett ? { fett: true } : {}), ...(art.kursiv ? { kursiv: true } : {}), ...(art.unterstrichen ? { unterstrichen: true } : {}) });
      } else if (k instanceof HTMLElement) {
        const tag = k.tagName.toLowerCase();
        if (tag === 'br') {
          out.push({ text: '\n' });
          continue;
        }
        const s = k.style;
        laeufe(
          k,
          {
            fett: art.fett || tag === 'b' || tag === 'strong' || s.fontWeight === 'bold' || Number(s.fontWeight) >= 600,
            kursiv: art.kursiv || tag === 'i' || tag === 'em' || s.fontStyle === 'italic',
            unterstrichen: art.unterstrichen || tag === 'u' || s.textDecoration.includes('underline'),
          },
          out,
        );
      }
    }
  };
  const absatz = (el: Node, liste?: Absatz['liste']) => {
    const out: Lauf[] = [];
    laeufe(el, {}, out);
    // Zeilenumbruch am Ende (Platzhalter des Editors) entfällt
    while (out.length && out[out.length - 1].text === '\n') out.pop();
    const zusammen: Lauf[] = [];
    for (const l of out) {
      const v = zusammen[zusammen.length - 1];
      if (v && !!v.fett === !!l.fett && !!v.kursiv === !!l.kursiv && !!v.unterstrichen === !!l.unterstrichen) v.text += l.text;
      else zusammen.push({ ...l });
    }
    absaetze.push({ laeufe: zusammen, ...(liste ? { liste } : {}) });
  };
  for (const k of Array.from(wurzel.childNodes)) {
    if (k instanceof HTMLElement && (k.tagName === 'UL' || k.tagName === 'OL')) {
      for (const li of Array.from(k.children)) absatz(li, k.tagName === 'UL' ? 'punkt' : 'nummer');
    } else if (k instanceof HTMLElement && (k.tagName === 'P' || k.tagName === 'DIV')) absatz(k);
    else if (k.nodeType === 3 && k.textContent?.trim()) absatz(k);
    else if (k instanceof HTMLElement) absatz(k);
  }
  while (absaetze.length && !absaetze[absaetze.length - 1].laeufe.some((l) => l.text.trim())) absaetze.pop();
  return absaetze;
}

/** Tabulator an der Schreibmarke einfügen – im Editor als Geviertleerzeichen (alsHtml/ausHtml wandeln es in \t) */
function tabulatorEinfuegen(feld: HTMLElement) {
  // insertText hält den Rückgängig-Stapel des Editors (Strg+Z im Feld); ohne den Befehl über die Auswahl
  if (typeof document.execCommand === 'function' && document.execCommand('insertText', false, '\u2003')) return;
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return;
  const r = sel.getRangeAt(0);
  if (!feld.contains(r.commonAncestorContainer)) return;
  r.deleteContents();
  const t = document.createTextNode('\u2003');
  r.insertNode(t);
  r.setStartAfter(t);
  r.collapse(true);
  sel.removeAllRanges();
  sel.addRange(r);
}

export function Langtext({
  wert,
  onChange,
  nurLesen = false,
  zurueck = 'zur Tabelle',
}: {
  wert: Formattext;
  onChange: (f: Formattext) => void;
  nurLesen?: boolean;
  /** wohin das zweite Esc führt – für den Hinweis unter dem Feld (im Dialog z. B. „zur Liste“) */
  zurueck?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const zuletzt = useRef<Formattext>(wert);
  // begonnene Eingabe zählt als ungespeicherte LV-Änderung (●), auch solange die Schreibmarke im Feld steht
  const fokus = useRef(false);
  useEntwurfAufraeumen(fokus);
  /** nach Esc: Tab springt wieder zum nächsten Feld (bis zur nächsten Taste bzw. bis zum Verlassen) – „Esc, dann Tab“ */
  const tabFrei = useRef(false);
  const [tabFreiSichtbar, setTabFreiSichtbar] = useState(false);
  const tabFreiSetzen = (frei: boolean) => {
    tabFrei.current = frei;
    setTabFreiSichtbar(frei);
  };
  const hinweisId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el || document.activeElement === el) return;
    el.innerHTML = alsHtml(wert);
    zuletzt.current = wert;
  }, [wert]);
  const uebernehmen = () => {
    fokus.current = false;
    tabFreiSetzen(false);
    entwurfSetzen(false);
    const el = ref.current;
    if (!el) return;
    const neu = ausHtml(el);
    if (!gleicherText(neu, zuletzt.current)) {
      zuletzt.current = neu;
      onChange(neu);
    }
  };
  const [zustand, setZustand] = useState<Record<string, boolean>>({});
  /** Zustand der Formatknöpfe (aria-pressed) an der Schreibmarke */
  const zustandLesen = () => {
    if (typeof document.queryCommandState !== 'function') return;
    const z: Record<string, boolean> = {};
    for (const b of ['bold', 'italic', 'underline', 'insertUnorderedList']) {
      try {
        z[b] = document.queryCommandState(b);
      } catch {
        z[b] = false;
      }
    }
    setZustand(z);
  };
  const befehl = (b: string) => {
    ref.current?.focus();
    document.execCommand(b);
    zustandLesen();
  };
  return (
    <>
      <div className="ava-langtext">
        {!nurLesen && (
          <div className="ava-langtext-leiste" role="toolbar" aria-label="Format">
            <button className="small" onMouseDown={(e) => e.preventDefault()} onClick={() => befehl('bold')} title="Fett (Strg+B)" aria-label="Fett" aria-pressed={!!zustand.bold}>
              <b>F</b>
            </button>
            <button className="small" onMouseDown={(e) => e.preventDefault()} onClick={() => befehl('italic')} title="Kursiv (Strg+I)" aria-label="Kursiv" aria-pressed={!!zustand.italic}>
              <i>K</i>
            </button>
            <button
              className="small"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => befehl('underline')}
              title="Unterstrichen (Strg+U)"
              aria-label="Unterstrichen"
              aria-pressed={!!zustand.underline}
            >
              <u>U</u>
            </button>
            <button
              className="small"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => befehl('insertUnorderedList')}
              title="Aufzählung"
              aria-label="Aufzählung"
              aria-pressed={!!zustand.insertUnorderedList}
            >
              • Liste
            </button>
          </div>
        )}
        <div
          ref={ref}
          className="ava-langtext-flaeche"
          role="textbox"
          aria-multiline="true"
          aria-label="Langtext"
          aria-describedby={nurLesen ? undefined : hinweisId}
          aria-readonly={nurLesen || undefined}
          onKeyUp={zustandLesen}
          onMouseUp={zustandLesen}
          contentEditable={!nurLesen}
          suppressContentEditableWarning
          spellCheck
          lang="de"
          onFocus={() => (fokus.current = true)}
          onInput={() => ref.current && entwurfSetzen(!gleicherText(ausHtml(ref.current), zuletzt.current))}
          onBlur={uebernehmen}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              // zweistufig: erstes Esc gibt Tab frei (weiter zum nächsten Feld), zweites verlässt das Feld (zurück zur Tabelle)
              if (nurLesen || tabFrei.current) ref.current?.blur();
              else {
                e.preventDefault();
                tabFreiSetzen(true);
              }
            } else if (e.key === 'Tab') {
              // Tab setzt einen Tabulator (wie in der LV-Datei); Umschalt+Tab und Tab nach Esc wechseln das Feld
              if (!nurLesen && !tabFrei.current && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && !e.nativeEvent.isComposing && ref.current) {
                e.preventDefault();
                tabulatorEinfuegen(ref.current);
                // für den Ersatzweg ohne insertText (der löst selbst kein input aus)
                entwurfSetzen(!gleicherText(ausHtml(ref.current), zuletzt.current));
              }
            } else if (tabFrei.current && !['Shift', 'Control', 'Alt', 'AltGraph', 'Meta'].includes(e.key)) tabFreiSetzen(false);
          }}
        />
      </div>
      {/* unter dem Kasten (als Geschwister in .field); zeigt, was Tab gerade tut */}
      {!nurLesen && (
        <span id={hinweisId} className="field-hint" aria-live="polite">
          {tabFreiSichtbar ? `Tab: weiter zum nächsten Feld. Esc: zurück ${zurueck}.` : `Tab setzt einen Tabulator. Zum nächsten Feld: Esc, dann Tab. Zurück ${zurueck}: zweimal Esc.`}
        </span>
      )}
    </>
  );
}
