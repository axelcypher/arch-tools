import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { bestaetigen } from '@core/ui/Rueckfrage';
import { Symbol } from '@core/ui/Symbol';
import type { Abschnitt, Hinweis, Lv, LvElement, Position } from '../../lv/modell';
import {
  abschnittNeuNummerieren,
  aendereElement,
  elementKopie,
  entferneElement,
  finde,
  fuegeEin,
  istFortlaufend,
  neueId,
  neuNummerieren,
  ozFestGrund,
  ozFormat,
  ozProbleme,
  POSITIONSARTEN,
  positionsOrt,
  zaehltInSumme,
  zwischenOz,
} from '../../lv/modell';
import { mitOzNachfuehren, useOzAutomatik } from '../../lv/ozAutomatik';
import { useLvAblage } from '../../lv/ablage';
import { summen } from '../../lv/rechnen';
import { euro } from '../../abrechnung/pruefung';
import { useAva } from '../../store';
import { TextEingabe, zahlDE, ZahlEingabe } from '../eingaben';
import { MenueKnopf, zeigeMenue, zeigeMenueAn, type MenuePunkt } from '@core/ui/Menue';
import { Werkzeugleiste } from '@core/ui/Werkzeugleiste';
import { Karte } from '@core/ui/Karte';
import { BreitenLeiste } from '@core/ui/Leiste';
import { AnsichtKarte } from '../AnsichtKarte';
import { einheitPatch, EINHEITEN, ElementPanel } from './ElementPanel';
import { Textbibliothek } from './Textbibliothek';

interface Zeile {
  el: LvElement;
  tiefe: number;
  oz: string;
  eltern: string | null;
}

/** Gliederung als Zeilen (Abschnitte, darunter ihre Elemente) mit voller OZ nach der Maske */
export function zeilenVon(lv: Lv): Zeile[] {
  const out: Zeile[] = [];
  const ebenen = lv.ozMaske.ebenen.filter((e) => e.aktiv);
  const rek = (liste: LvElement[], tiefe: number, praefix: string[], eltern: string | null) => {
    for (const el of liste) {
      if (el.art === 'abschnitt') {
        const teil = ozFormat(el.oz, ebenen[tiefe]?.stellen ?? 2);
        out.push({ el, tiefe, oz: [...praefix, teil].join('.'), eltern });
        rek(el.kinder, tiefe + 1, [...praefix, teil], el.id);
      } else if (el.art === 'position') {
        out.push({ el, tiefe, oz: [...praefix, ozFormat(el.oz, lv.ozMaske.position.stellen)].join('.'), eltern });
      } else out.push({ el, tiefe, oz: '', eltern });
    }
  };
  rek(lv.elemente, 0, [], null);
  return out;
}

export const ART_KURZ: Record<string, string> = { normal: '', bedarf: 'Bedarf', wahl: 'Wahl', grund: 'Grund', zulage: 'Zulage' };

/** Element für das Einfügen aus der Ablage: neue Kennungen, von den Preisen nur der Kostenansatz (Bieterpreise gehören
 *  zur ursprünglichen Position, im anderen LV auch zu anderen Bietern), ohne Nachtrag (die Kopie ist eine neue Position) */
export function fuerEinfuegen(el: LvElement): LvElement {
  const kopie = elementKopie(el);
  const saeubern = (e: LvElement): LvElement =>
    e.art === 'position' ? { ...e, preise: e.preise['0'] ? { '0': e.preise['0'] } : {}, nachtrag: undefined } : e.art === 'abschnitt' ? { ...e, kinder: e.kinder.map(saeubern) } : e;
  return saeubern(kopie);
}

/**
 * „Neu nummerieren“ für das ganze LV (im Menü „LV“ und im Menü „OZ“) bzw. – mit `abschnitt` – für den Inhalt eines
 * Abschnitts. Das ganze LV immer nach Rückfrage, ein Abschnitt nur, wenn die OZ fest sind (Bieter, Angebote, Auftrag,
 * Nachträge); sonst direkt (Strg+Z macht es rückgängig).
 */
export async function lvNeuNummerieren(abschnitt?: { id: string; oz: string }) {
  const o = useAva.getState().lv;
  if (!o) return;
  const fest = ozFestGrund(o.lv);
  if (!abschnitt || fest) {
    const umfang = abschnitt ? `Die Abschnitte und Positionen in Abschnitt ${abschnitt.oz} bekommen` : 'Alle Abschnitte und Positionen bekommen';
    const text = `${umfang} fortlaufende Ordnungszahlen nach der OZ-Maske (Positionen in Schritten von ${o.lv.ozMaske.position.schritt}).${
      fest ? ` ${fest.split(' – ')[0]}: Die Preise bleiben bei ihren Positionen, die OZ weichen danach aber von den Unterlagen der Bieter ab.` : ' Nach dem Versand an die Bieter nicht mehr empfehlenswert.'
    } Rückgängig mit Strg+Z.`;
    if (!(await bestaetigen('Neu nummerieren?', text, 'Neu nummerieren'))) return;
  }
  useAva.getState().lvAendern((l) => (abschnitt ? abschnittNeuNummerieren(l, abschnitt.id) : { ...l, elemente: neuNummerieren(l.elemente, l.ozMaske) }));
}

/** Längste OZ nach der Maske (in Zeichen) – die OZ-Spalte hält diese Breite, damit sie beim Ein- und Ausrücken nicht springt */
const ozBreite = (lv: Lv) => {
  const ebenen = lv.ozMaske.ebenen.filter((e) => e.aktiv);
  return ebenen.reduce((n, e) => n + e.stellen + 1, 0) + lv.ozMaske.position.stellen;
};

export function LvEditor({ lvBefehle }: { lvBefehle?: () => MenuePunkt[] } = {}) {
  const offen = useAva((s) => s.lv)!;
  const auswahl = useAva((s) => s.auswahl);
  const lv = offen.lv;
  const zeilen = useMemo(() => zeilenVon(lv), [lv]);
  const s = useMemo(() => summen(lv), [lv]);
  const [bibliothek, setBibliothek] = useState<'einfuegen' | null>(null);
  const [suche, setSuche] = useState('');
  /** Zeile, deren Titel gerade in der Liste bearbeitet wird (F2, Doppelklick, Kontextmenü) – sonst ist der Titel Text,
   *  damit ein Klick nur wählt und die Tastatur der Tabelle bleibt */
  const [bearbeitet, setBearbeitet] = useState<string | null>(null);
  const tabelle = useRef<HTMLDivElement>(null);
  const aendern = useAva.getState().lvAendern;
  /** Änderung der Gliederung (hinzufügen, einfügen, verschieben, entfernen): führt die OZ nach, wenn eingeschaltet */
  const gliederung = (f: (l: Lv) => Lv) => aendern((l) => mitOzNachfuehren(l, f(l)));
  const ozAutomatisch = useOzAutomatik((z) => z.an);
  const probleme = useMemo(() => ozProbleme(lv), [lv]);
  const problemIds = useMemo(() => new Set([...probleme.dubletten, ...probleme.ungeordnet]), [probleme]);
  const dublettenIds = useMemo(() => new Set(probleme.dubletten), [probleme]);
  const ablage = useLvAblage((a) => a.element);
  const gewaehlt = auswahl ? finde(lv.elemente, auswahl) : null;
  /** Gegenstand der Symbolknöpfe (Umsortieren, Ein-/Ausrücken); ohne Auswahl sind sie gesperrt */
  const gegenstand = gewaehlt?.el.art === 'abschnitt' ? 'Abschnitt' : gewaehlt?.el.art === 'hinweis' ? (gewaehlt.el.vorbemerkung ? 'Vorbemerkung' : 'Hinweis') : 'Position';
  const sichtbar = useMemo(() => {
    const q = suche.trim().toLowerCase();
    if (!q) return zeilen;
    // Treffer samt ihrer Abschnitte (damit der Zusammenhang sichtbar bleibt)
    const nachId = new Map(zeilen.map((z) => [z.el.id, z]));
    const zeigen = new Set<string>();
    for (const z of zeilen) {
      if (!`${z.oz} ${z.el.kurztext}`.toLowerCase().includes(q)) continue;
      zeigen.add(z.el.id);
      for (let e = z.eltern; e && !zeigen.has(e); e = nachId.get(e)?.eltern ?? null) zeigen.add(e);
    }
    return zeilen.filter((z) => zeigen.has(z.el.id));
  }, [zeilen, suche]);
  const sucheLeeren = () => {
    setSuche('');
    tabelle.current?.focus();
  };

  useEffect(() => {
    if (!bearbeitet) return;
    const feld = tabelle.current?.querySelector<HTMLInputElement>(`[data-id="${bearbeitet}"] input.ava-titel-feld`);
    feld?.focus();
    feld?.select();
  }, [bearbeitet]);

  useEffect(() => {
    if (!auswahl) return;
    tabelle.current?.querySelector(`[data-id="${auswahl}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [auswahl]);

  /** Ort für ein neues Element: im gewählten Abschnitt am Ende, sonst hinter dem gewählten Element */
  const ort = (art: LvElement['art']): { in: string | null; index?: number; geschwister: LvElement[]; tiefe: number } => {
    let o: { in: string | null; index?: number; geschwister: LvElement[]; tiefe: number };
    if (!gewaehlt) o = { in: null, geschwister: lv.elemente, tiefe: 0 };
    else if (gewaehlt.el.art === 'abschnitt' && art !== 'abschnitt') o = { in: gewaehlt.el.id, geschwister: gewaehlt.el.kinder, tiefe: gewaehlt.pfad.length + 1 };
    else if (art === 'abschnitt' && gewaehlt.el.art !== 'abschnitt' && gewaehlt.pfad.length) {
      // Abschnitt bei gewählter Position bzw. gewähltem Hinweis: hinter den umgebenden Abschnitt (nicht neben die Positionen)
      const umgebend = gewaehlt.pfad[gewaehlt.pfad.length - 1];
      const ueber = gewaehlt.pfad[gewaehlt.pfad.length - 2];
      const geschwister = ueber ? ueber.kinder : lv.elemente;
      o = { in: ueber?.id ?? null, index: geschwister.findIndex((e) => e.id === umgebend.id) + 1, geschwister, tiefe: gewaehlt.pfad.length - 1 };
    } else o = { in: gewaehlt.pfad[gewaehlt.pfad.length - 1]?.id ?? null, index: gewaehlt.index + 1, geschwister: gewaehlt.eltern, tiefe: gewaehlt.pfad.length };
    // eine Position nie neben Abschnitte derselben Ebene, sondern in den Abschnitt davor
    return art === 'position' ? positionsOrt(lv.elemente, o.in, o.index) : o;
  };
  const aktiveEbenen = lv.ozMaske.ebenen.filter((e) => e.aktiv);
  /** Unterabschnitt: nur unter einem gewählten Abschnitt und nur, wenn die OZ-Maske eine weitere Ebene hat */
  const kannUnter = gewaehlt?.el.art === 'abschnitt' && !!aktiveEbenen[gewaehlt.pfad.length + 1];

  const neu = (art: 'abschnitt' | 'unterabschnitt' | 'position' | 'hinweis' | 'vorbemerkung', vorlage?: Partial<Position>) => {
    // Vorbemerkung und Hinweis aus einer Vorlage übernehmen nur Überschrift und Text
    const o =
      art === 'vorbemerkung'
        ? { in: null, index: lv.elemente.filter((e) => e.art === 'hinweis' && e.vorbemerkung).length, geschwister: lv.elemente, tiefe: 0 }
        : art === 'unterabschnitt'
          ? gewaehlt?.el.art === 'abschnitt'
            ? { in: gewaehlt.el.id, geschwister: gewaehlt.el.kinder, tiefe: gewaehlt.pfad.length + 1 }
            : ort('abschnitt')
          : ort(art);
    const ebene = aktiveEbenen[o.tiefe];
    let el: LvElement;
    if (art === 'abschnitt' || art === 'unterabschnitt') el = { id: neueId(), art: 'abschnitt', oz: zwischenOz(o.geschwister, o.index, 'abschnitt', ebene?.stellen ?? 2, ebene?.schritt ?? 1), kurztext: 'Neuer Abschnitt', langtext: [], kinder: [] } satisfies Abschnitt;
    else if (art === 'position')
      el = {
        id: neueId(),
        art: 'position',
        oz: zwischenOz(o.geschwister, o.index, 'position', lv.ozMaske.position.stellen, lv.ozMaske.position.schritt),
        kurztext: vorlage?.kurztext ?? 'Neue Position',
        langtext: vorlage?.langtext ?? [],
        einheit: vorlage?.einheit ?? 'm²',
        menge: vorlage?.menge ?? null,
        positionsart: 'normal',
        ...(vorlage?.kostengruppe ? { kostengruppe: vorlage.kostengruppe } : {}),
        preise: vorlage?.preise ?? {},
      } satisfies Position;
    else
      el = {
        id: neueId(),
        art: 'hinweis',
        kurztext: vorlage?.kurztext ?? (art === 'vorbemerkung' ? 'Vorbemerkung' : 'Hinweis'),
        langtext: vorlage?.langtext ?? [],
        ...(art === 'vorbemerkung' ? { vorbemerkung: true } : {}),
      } satisfies Hinweis;
    gliederung((l) => ({ ...l, elemente: fuegeEin(l.elemente, el, o.in, o.index) }));
    useAva.getState().setAuswahl(el.id);
  };

  /** `fragen`: ein Abschnitt mit Inhalt erst nach Rückfrage (Ausschneiden fragt nicht – der Inhalt liegt in der Ablage) */
  const loeschen = async (fragen = true) => {
    if (!gewaehlt) return;
    const el = gewaehlt.el;
    const anzahl = el.art === 'abschnitt' ? zeilen.filter((z) => z.oz.startsWith(`${zeilen.find((x) => x.el.id === el.id)!.oz}.`)).length : 0;
    if (fragen && el.art === 'abschnitt' && anzahl && !(await bestaetigen('Abschnitt entfernen?', `„${el.kurztext}“ mit ${anzahl} Element(en) darin entfernen? (Rückgängig mit Strg+Z)`, 'Entfernen', true))) return;
    const i = zeilen.findIndex((z) => z.el.id === el.id);
    gliederung((l) => ({ ...l, elemente: entferneElement(l.elemente, el.id) }));
    const naechste = zeilen.slice(i + 1).find((z) => !z.oz.startsWith(`${zeilen[i].oz}.`) || !zeilen[i].oz) ?? zeilen[i - 1];
    useAva.getState().setAuswahl(naechste?.el.id ?? null);
  };

  const verschieben = (richtung: -1 | 1) => {
    if (!gewaehlt) return;
    const { index, eltern, pfad } = gewaehlt;
    const ziel = index + richtung;
    if (ziel < 0 || ziel >= eltern.length) return;
    const liste = [...eltern];
    [liste[index], liste[ziel]] = [liste[ziel], liste[index]];
    const elternAbschnitt = pfad[pfad.length - 1];
    gliederung((l) => ({ ...l, elemente: elternAbschnitt ? aendereElement(l.elemente, elternAbschnitt.id, (a) => ({ ...(a as Abschnitt), kinder: liste })) : liste }));
  };

  /** in den Abschnitt davor (eine Ebene tiefer) bzw. aus dem Abschnitt heraus */
  const einruecken = (rein: boolean) => {
    if (!gewaehlt) return;
    const el = gewaehlt.el;
    if (rein) {
      const vorher = [...gewaehlt.eltern.slice(0, gewaehlt.index)].reverse().find((e) => e.art === 'abschnitt') as Abschnitt | undefined;
      if (!vorher) return;
      gliederung((l) => ({ ...l, elemente: fuegeEin(entferneElement(l.elemente, el.id), el, vorher.id) }));
    } else {
      const eltern = gewaehlt.pfad[gewaehlt.pfad.length - 1];
      if (!eltern) return;
      const grosseltern = gewaehlt.pfad[gewaehlt.pfad.length - 2];
      const ohne = entferneElement(lv.elemente, el.id);
      const liste = grosseltern ? (finde(ohne, grosseltern.id)!.el as Abschnitt).kinder : ohne;
      const pos = liste.findIndex((e) => e.id === eltern.id) + 1;
      gliederung((l) => ({ ...l, elemente: fuegeEin(entferneElement(l.elemente, el.id), el, grosseltern?.id ?? null, pos) }));
    }
  };

  const duplizieren = () => {
    if (!gewaehlt) return;
    const kopie = elementKopie(gewaehlt.el);
    // die Kopie bekommt eine freie OZ direkt dahinter (0010 → 0015), sonst hinter der höchsten – keine doppelte Ordnungszahl
    if (kopie.art === 'position') kopie.oz = zwischenOz(gewaehlt.eltern, gewaehlt.index + 1, 'position', lv.ozMaske.position.stellen, lv.ozMaske.position.schritt);
    else if (kopie.art === 'abschnitt') {
      const ebene = lv.ozMaske.ebenen.filter((e) => e.aktiv)[gewaehlt.pfad.length];
      kopie.oz = zwischenOz(gewaehlt.eltern, gewaehlt.index + 1, 'abschnitt', ebene?.stellen ?? 2, ebene?.schritt ?? 1);
    }
    const eltern = gewaehlt.pfad[gewaehlt.pfad.length - 1];
    gliederung((l) => ({ ...l, elemente: fuegeEin(l.elemente, kopie, eltern?.id ?? null, gewaehlt.index + 1) }));
    useAva.getState().setAuswahl(kopie.id);
  };

  const kopieren = () => {
    if (gewaehlt) useLvAblage.getState().setzen(gewaehlt.el);
  };
  const ausschneiden = () => {
    if (!gewaehlt) return;
    kopieren();
    void loeschen(false);
  };
  /** Element aus der Ablage einfügen – an derselben Stelle wie ein neues Element dieser Art, mit der nächsten freien OZ */
  const einfuegen = () => {
    const quelle = useLvAblage.getState().element;
    if (!quelle) return;
    const kopie = fuerEinfuegen(quelle);
    const o = ort(kopie.art);
    if (kopie.art === 'position') kopie.oz = zwischenOz(o.geschwister, o.index, 'position', lv.ozMaske.position.stellen, lv.ozMaske.position.schritt);
    else if (kopie.art === 'abschnitt') {
      kopie.oz = zwischenOz(o.geschwister, o.index, 'abschnitt', aktiveEbenen[o.tiefe]?.stellen ?? 2, aktiveEbenen[o.tiefe]?.schritt ?? 1);
      // der Inhalt nach der OZ-Maske dieses LV (die Ablage kann aus einem anderen LV stammen)
      kopie.kinder = neuNummerieren(kopie.kinder, lv.ozMaske, o.tiefe + 1);
    }
    gliederung((l) => ({ ...l, elemente: fuegeEin(l.elemente, kopie, o.in, o.index) }));
    useAva.getState().setAuswahl(kopie.id);
  };

  /** Kurztext bzw. Bezeichnung der gewählten Zeile direkt in der Liste bearbeiten (F2); Hinweise im Seitenpanel */
  const titelBearbeiten = () => {
    if (gewaehlt && gewaehlt.el.art !== 'hinweis') setBearbeitet(gewaehlt.el.id);
    else document.querySelector<HTMLElement>('.ava-panel [data-feld="kurztext"]')?.focus();
  };

  const tasten = (e: React.KeyboardEvent) => {
    const ziel = e.target as HTMLElement;
    // Enter bzw. Esc in einem Feld der Liste übernimmt bzw. verwirft (das Feld selbst) und führt zurück in die Tabelle
    if ((e.key === 'Enter' || e.key === 'Escape') && ziel.matches('input.zelle') && tabelle.current) {
      // erst nach dem Neuzeichnen: das Feld kennt dann den übernommenen Wert, sein Verlassen übernimmt nicht noch einmal
      // (sonst zwei Schritte im Verlauf)
      const t = tabelle.current;
      requestAnimationFrame(() => {
        if (document.activeElement === ziel || !t.contains(document.activeElement)) t.focus();
      });
      return;
    }
    if (ziel.closest('input, textarea, [contenteditable="true"], select')) return;
    const strg = e.ctrlKey || e.metaKey;
    if (strg && !e.shiftKey && !e.altKey && ['c', 'x', 'v'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      ({ c: kopieren, x: ausschneiden, v: einfuegen })[e.key.toLowerCase() as 'c' | 'x' | 'v']();
      return;
    }
    if (e.key === 'F2') {
      e.preventDefault();
      titelBearbeiten();
      return;
    }
    const i = sichtbar.findIndex((z) => z.el.id === auswahl);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = sichtbar[Math.max(0, Math.min(sichtbar.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (n) useAva.getState().setAuswahl(n.el.id);
    } else if (e.key === 'Delete') {
      e.preventDefault();
      void loeschen();
    } else if (e.key.toLowerCase() === 'd' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      duplizieren();
    } else if (e.key === 'Insert') {
      e.preventDefault();
      neu('position');
    } else if (e.key === 'Enter' && auswahl) {
      // zum Bearbeiten ins Seitenpanel (Esc dort führt zurück)
      e.preventDefault();
      document.querySelector<HTMLElement>('.ava-panel [data-feld="kurztext"]')?.focus();
    }
  };

  const ozKlasse = (id: string) => `ava-oz${problemIds.has(id) ? ' ava-oz-problem' : ''}`;
  /** Grund einer auffälligen OZ: als Tooltip und – für Screenreader – als Text in der Zelle (die Farbe allein reicht nicht) */
  const ozGrund = (id: string) => (dublettenIds.has(id) ? 'OZ doppelt' : problemIds.has(id) ? 'OZ nicht aufsteigend' : undefined);
  const ozZelle = (id: string, oz: string) => {
    const grund = ozGrund(id);
    return (
      <td className={ozKlasse(id)} title={grund}>
        {oz}
        {grund && <span className="unsichtbar">, {grund}</span>}
      </td>
    );
  };

  const ka = s.bieter.get(0);
  const positionsZahl = zeilen.filter((z) => z.el.art === 'position').length;

  const kannHoch = !!gewaehlt && gewaehlt.index > 0;
  const kannRunter = !!gewaehlt && gewaehlt.index < gewaehlt.eltern.length - 1;
  const kannAus = !!gewaehlt?.pfad.length;
  const kannEin = !!gewaehlt && gewaehlt.eltern.slice(0, gewaehlt.index).some((e) => e.art === 'abschnitt');
  const hinzufuegenPunkte = (): MenuePunkt[] => [
    { text: 'Abschnitt', titel: 'Abschnitt (Los, Titel) hinter dem gewählten bzw. am Ende', aktion: () => neu('abschnitt') },
    {
      text: 'Unterabschnitt',
      titel: 'Abschnitt eine Ebene tiefer im gewählten Abschnitt',
      deaktiviert: !kannUnter,
      hinweis: kannUnter ? undefined : gewaehlt?.el.art === 'abschnitt' ? 'OZ-Maske ohne weitere Ebene' : 'Erst Abschnitt wählen',
      aktion: () => neu('unterabschnitt'),
    },
    { text: 'Hinweis', titel: 'Hinweistext im Abschnitt', aktion: () => neu('hinweis') },
    { text: 'Vorbemerkung', titel: 'Vorbemerkung vor der Gliederung', aktion: () => neu('vorbemerkung') },
    { text: 'Aus Vorlage …', titel: 'Position, Vorbemerkung oder Hinweis aus den Vorlagetexten des Büros hinzufügen', aktion: () => setBibliothek('einfuegen') },
  ];

  const fortlaufend = useMemo(() => istFortlaufend(lv.elemente, lv.ozMaske), [lv]);
  const fest = useMemo(() => ozFestGrund(lv), [lv]);
  /** Abschnitt für „Abschnitt neu nummerieren“: der gewählte bzw. der um das gewählte Element */
  const ozAbschnitt = gewaehlt ? (gewaehlt.el.art === 'abschnitt' ? gewaehlt.el : gewaehlt.pfad[gewaehlt.pfad.length - 1]) : undefined;
  const ozAbschnittZeile = ozAbschnitt ? zeilen.find((z) => z.el.id === ozAbschnitt.id) : undefined;
  /** zur nächsten doppelten bzw. nicht aufsteigenden OZ (hinter der Wahl, dann wieder von vorn) */
  const naechstesProblem = () => {
    const reihe = zeilen.filter((z) => problemIds.has(z.el.id));
    if (!reihe.length) return;
    const i = zeilen.findIndex((z) => z.el.id === auswahl);
    const ziel = reihe.find((z) => zeilen.indexOf(z) > i) ?? reihe[0];
    if (!sichtbar.includes(ziel)) setSuche('');
    useAva.getState().setAuswahl(ziel.el.id);
    tabelle.current?.focus();
  };
  const problemText = [
    probleme.dubletten.length ? `${probleme.dubletten.length} OZ doppelt` : '',
    probleme.ungeordnet.length ? `${probleme.ungeordnet.length} OZ nicht aufsteigend` : '',
  ]
    .filter(Boolean)
    .join(', ');
  /** Menü „OZ“: automatisch nachführen, neu nummerieren (LV bzw. Abschnitt), auffällige OZ zeigen */
  const ozPunkte = (): MenuePunkt[] => [
    {
      text: 'OZ automatisch nachführen',
      haken: ozAutomatisch,
      titel: fest
        ? fest
        : !fortlaufend
          ? 'Das LV ist nicht fortlaufend nach der OZ-Maske nummeriert – seine OZ bleiben, wie sie sind. Erst „Neu nummerieren“, dann wird nachgeführt.'
          : 'Nach Hinzufügen, Einfügen, Duplizieren, Verschieben, Ein-/Ausrücken und Entfernen fortlaufend nach der OZ-Maske nummerieren (persönliche Einstellung)',
      hinweis: !ozAutomatisch ? undefined : fest ? fest.split(' – ')[0] : !fortlaufend ? 'LV nicht fortlaufend' : undefined,
      aktion: () => useOzAutomatik.getState().setzen(!ozAutomatisch),
    },
    { trenner: true },
    { text: 'Neu nummerieren …', titel: 'Alle Ordnungszahlen nach der OZ-Maske neu vergeben', aktion: () => void lvNeuNummerieren() },
    {
      text: ozAbschnittZeile ? `Abschnitt ${ozAbschnittZeile.oz} neu nummerieren` : 'Abschnitt neu nummerieren',
      titel: 'Nur den Inhalt des Abschnitts neu nummerieren – der Abschnitt behält seine OZ',
      deaktiviert: !ozAbschnitt,
      hinweis: ozAbschnitt ? undefined : 'Erst Abschnitt wählen',
      aktion: () => ozAbschnitt && ozAbschnittZeile && void lvNeuNummerieren({ id: ozAbschnitt.id, oz: ozAbschnittZeile.oz }),
    },
    ...(problemIds.size ? ([{ trenner: true }, { text: 'Nächste auffällige OZ zeigen', symbol: 'ziel', titel: problemText, aktion: naechstesProblem }] satisfies MenuePunkt[]) : []),
  ];

  const ablageHinweis = ablage ? undefined : 'Ablage leer';
  const erstWaehlen = gewaehlt ? undefined : 'Erst wählen';
  /** Kontextmenü der Liste: für die gewählte Zeile bzw. (ohne Wahl) Hinzufügen, Einfügen und die Befehle des LV */
  const kontextPunkte = (): MenuePunkt[] => {
    const el = gewaehlt?.el;
    const punkte: MenuePunkt[] = [
      { text: 'Position hinzufügen', symbol: 'plus', tasten: 'Einfg', titel: el?.art === 'abschnitt' ? 'Position am Ende des Abschnitts' : 'Position hinter der gewählten bzw. am Ende', aktion: () => neu('position') },
      { text: 'Hinzufügen', unter: hinzufuegenPunkte() },
    ];
    if (el) {
      punkte.push(
        { trenner: true },
        { text: el.art === 'abschnitt' ? 'Bezeichnung bearbeiten' : el.art === 'position' ? 'Kurztext bearbeiten' : 'Überschrift bearbeiten', symbol: 'stift', tasten: 'F2', aktion: titelBearbeiten },
        { text: 'Eigenschaften', titel: 'Im Seitenpanel bearbeiten (Esc zurück)', tasten: 'Enter', aktion: () => document.querySelector<HTMLElement>('.ava-panel [data-feld="kurztext"]')?.focus() },
      );
      if (el.art === 'position') {
        const nurAslv = offen.format === 'aslv';
        punkte.push({
          text: 'Art der Position',
          unter: POSITIONSARTEN.map((a) => {
            const gesperrt = nurAslv && !!a.nurEigen && a.id !== el.positionsart;
            return {
              text: a.name,
              titel: a.text,
              gewaehlt: a.id === el.positionsart,
              deaktiviert: gesperrt,
              hinweis: gesperrt ? 'Nicht in .aslv' : undefined,
              aktion: () => aendern((l) => ({ ...l, elemente: aendereElement(l.elemente, el.id, (p) => ({ ...(p as Position), positionsart: a.id })) })),
            };
          }),
        });
      }
    }
    punkte.push(
      { trenner: true },
      { text: 'Ausschneiden', tasten: 'Strg+X', deaktiviert: !el, hinweis: erstWaehlen, aktion: ausschneiden },
      { text: 'Kopieren', symbol: 'kopie', tasten: 'Strg+C', deaktiviert: !el, hinweis: erstWaehlen, aktion: kopieren },
      { text: 'Einfügen', symbol: 'einfuegen', tasten: 'Strg+V', titel: ablage ? `„${ablage.kurztext}“ einfügen` : undefined, deaktiviert: !ablage, hinweis: ablageHinweis, aktion: einfuegen },
    );
    if (el) {
      punkte.push(
        { text: 'Duplizieren', symbol: 'stapel', tasten: 'Strg+D', aktion: duplizieren },
        { trenner: true },
        { text: 'Nach oben', symbol: 'nachOben', deaktiviert: !kannHoch, hinweis: kannHoch ? undefined : 'Schon oben', aktion: () => verschieben(-1) },
        { text: 'Nach unten', symbol: 'nachUnten', deaktiviert: !kannRunter, hinweis: kannRunter ? undefined : 'Schon unten', aktion: () => verschieben(1) },
        { text: 'Ausrücken', titel: 'Aus dem Abschnitt heraus (eine Ebene höher)', symbol: 'ausruecken', deaktiviert: !kannAus, hinweis: kannAus ? undefined : 'Oberste Ebene', aktion: () => einruecken(false) },
        { text: 'Einrücken', titel: 'In den Abschnitt davor (eine Ebene tiefer)', symbol: 'einruecken', deaktiviert: !kannEin, hinweis: kannEin ? undefined : 'Kein Abschnitt davor', aktion: () => einruecken(true) },
      );
    }
    punkte.push({ trenner: true }, { text: 'OZ', unter: ozPunkte() });
    const lvPunkte = lvBefehle?.() ?? [];
    if (lvPunkte.length) punkte.push({ text: 'LV', unter: lvPunkte });
    if (el) punkte.push({ trenner: true }, { text: 'Entfernen', symbol: 'muell', tasten: 'Entf', gefahr: true, aktion: () => void loeschen() });
    return punkte;
  };
  const kontext = useRef(kontextPunkte);
  kontext.current = kontextPunkte;
  /** Rechtsklick auf eine Zeile: erst wählen (synchron, damit das Menü schon für die neue Wahl gilt), dann das Menü. In
   *  einem Feld bleibt das Kontextmenü des Systems (Ausschneiden, Kopieren, Einfügen von Text) */
  const zeilenMenue = (e: React.MouseEvent, z: Zeile) => {
    if ((e.target as HTMLElement).closest('input, textarea')) {
      e.stopPropagation();
      return;
    }
    // Fokus in die Tabelle (auch aus einem Feld): dorthin kehrt er nach dem Menü zurück
    if (document.activeElement !== tabelle.current) tabelle.current?.focus();
    flushSync(() => useAva.getState().setAuswahl(z.el.id));
    zeigeMenue(e, kontext.current(), z.oz ? `${z.oz} ${z.el.kurztext}` : z.el.kurztext);
  };
  /** Titel (Kurztext bzw. Bezeichnung) direkt in der Zeile ändern */
  const titelSetzen = (id: string, kurztext: string) => aendern((l) => ({ ...l, elemente: aendereElement(l.elemente, id, (x) => ({ ...x, kurztext })) }));
  /** Titelzelle: Text (Doppelklick bearbeitet) bzw. während der Bearbeitung das Feld; Verlassen übernimmt und beendet */
  const titelInhalt = (el: Position | Abschnitt, label: string, marke?: React.ReactNode) =>
    bearbeitet === el.id ? (
      <div className="ava-titel-zelle" onBlur={() => setBearbeitet(null)}>
        <TextEingabe className="zelle ava-titel-feld" label={label} wert={el.kurztext} onChange={(t) => titelSetzen(el.id, t)} />
        {marke}
      </div>
    ) : (
      <div className="ava-titel-zelle" onDoubleClick={() => setBearbeitet(el.id)} title={`${el.kurztext} – Doppelklick oder F2: bearbeiten`}>
        <span className="ava-titel-text">{el.kurztext}</span>
        {marke}
      </div>
    );
  /** Kontextmenütaste in der Tabelle: Menü an der gewählten Zeile (der Fokus kehrt danach in die Tabelle zurück) */
  const tabellenMenue = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('input, textarea')) return;
    const z = sichtbar.find((x) => x.el.id === auswahl);
    const tr = z ? e.currentTarget.querySelector(`[data-id="${z.el.id}"]`) : null;
    if (tr && e.clientX === 0 && e.clientY === 0) {
      tr.scrollIntoView({ block: 'nearest' });
      const r = tr.getBoundingClientRect();
      const tabellenRand = e.currentTarget.getBoundingClientRect();
      zeigeMenue(
        { preventDefault: () => e.preventDefault(), stopPropagation: () => e.stopPropagation(), currentTarget: e.currentTarget, clientX: tabellenRand.left + 24, clientY: r.bottom } as unknown as MouseEvent,
        kontextPunkte(),
        z!.oz ? `${z!.oz} ${z!.el.kurztext}` : z!.el.kurztext,
      );
    } else zeigeMenue(e, kontextPunkte(), 'Leistungsverzeichnis');
  };

  const werkzeuge = (
    <Werkzeugleiste
      name="Werkzeuge Leistungsverzeichnis"
      className="ava-lv-leiste"
      teile={[
        {
          id: 'position',
          inhalt: (
            <button onClick={() => neu('position')} title="Position hinzufügen – im gewählten Abschnitt bzw. hinter der gewählten Position (Einfg)">
              <Symbol name="plus" /> Position
            </button>
          ),
        },
        {
          id: 'hinzufuegen',
          gruppe: true,
          rang: 5,
          inhalt: (
            <MenueKnopf title="Abschnitt, Hinweis, Vorbemerkung oder Position aus den Vorlagetexten hinzufügen" punkte={hinzufuegenPunkte}>
              <Symbol name="plus" /> Hinzufügen
            </MenueKnopf>
          ),
          menue: { text: 'Hinzufügen', unter: hinzufuegenPunkte() },
        },
        {
          id: 'gliederung',
          gruppe: true,
          rang: 2,
          inhalt: (
            <>
              <button className="icon" onClick={() => verschieben(-1)} disabled={!kannHoch} title={`${gegenstand} nach oben`} aria-label={`${gegenstand} nach oben`}>
                <Symbol name="nachOben" />
              </button>
              <button className="icon" onClick={() => verschieben(1)} disabled={!kannRunter} title={`${gegenstand} nach unten`} aria-label={`${gegenstand} nach unten`}>
                <Symbol name="nachUnten" />
              </button>
              <button className="icon" onClick={() => einruecken(false)} disabled={!kannAus} title={`${gegenstand} ausrücken: aus dem Abschnitt heraus (eine Ebene höher)`} aria-label={`${gegenstand} ausrücken`}>
                <Symbol name="ausruecken" />
              </button>
              <button className="icon" onClick={() => einruecken(true)} disabled={!kannEin} title={`${gegenstand} einrücken: in den Abschnitt davor (eine Ebene tiefer)`} aria-label={`${gegenstand} einrücken`}>
                <Symbol name="einruecken" />
              </button>
            </>
          ),
          menue: [
            { text: `${gegenstand} nach oben`, symbol: 'nachOben', deaktiviert: !kannHoch, aktion: () => verschieben(-1) },
            { text: `${gegenstand} nach unten`, symbol: 'nachUnten', deaktiviert: !kannRunter, aktion: () => verschieben(1) },
            { text: `${gegenstand} ausrücken`, symbol: 'ausruecken', deaktiviert: !kannAus, aktion: () => einruecken(false) },
            { text: `${gegenstand} einrücken`, symbol: 'einruecken', deaktiviert: !kannEin, aktion: () => einruecken(true) },
          ],
        },
        {
          id: 'ablage',
          gruppe: true,
          rang: 3,
          inhalt: (
            <>
              <button className="icon" onClick={kopieren} disabled={!gewaehlt} title={`${gegenstand} kopieren (Strg+C)`} aria-label={`${gegenstand} kopieren`} aria-keyshortcuts="Control+C">
                <Symbol name="kopie" />
              </button>
              <button
                className="icon"
                onClick={einfuegen}
                disabled={!ablage}
                title={ablage ? `„${ablage.kurztext}“ einfügen (Strg+V)` : 'Einfügen (Strg+V) – erst etwas kopieren'}
                aria-label="Einfügen"
                aria-keyshortcuts="Control+V"
              >
                <Symbol name="einfuegen" />
              </button>
              <button className="icon" onClick={duplizieren} disabled={!gewaehlt} title={`${gegenstand} duplizieren (Strg+D)`} aria-label={`${gegenstand} duplizieren`} aria-keyshortcuts="Control+D">
                <Symbol name="stapel" />
              </button>
            </>
          ),
          menue: [
            { text: 'Kopieren', symbol: 'kopie', tasten: 'Strg+C', deaktiviert: !gewaehlt, hinweis: erstWaehlen, aktion: kopieren },
            { text: 'Einfügen', symbol: 'einfuegen', tasten: 'Strg+V', deaktiviert: !ablage, hinweis: ablageHinweis, aktion: einfuegen },
            { text: 'Duplizieren', symbol: 'stapel', tasten: 'Strg+D', deaktiviert: !gewaehlt, hinweis: erstWaehlen, aktion: duplizieren },
          ],
        },
        {
          id: 'oz',
          gruppe: true,
          rang: 4,
          inhalt: (
            <MenueKnopf
              title={`Ordnungszahlen: automatisch nachführen (${ozAutomatisch ? 'an' : 'aus'}), neu nummerieren${problemIds.size ? ` – ${problemText}` : ''}`}
              ariaLabel={problemIds.size ? `OZ – ${problemText}` : undefined}
              punkte={ozPunkte}
            >
              OZ{problemIds.size ? (
                <>
                  {' '}
                  <span className="ava-oz-warnsymbol">
                    <Symbol name="warnung" />
                  </span>
                </>
              ) : null}
            </MenueKnopf>
          ),
          menue: { text: 'OZ', unter: ozPunkte() },
        },
        {
          id: 'verlauf',
          gruppe: true,
          rang: 1,
          menue: [
            { text: 'Rückgängig', symbol: 'rueckgaengig', tasten: 'Strg+Z', deaktiviert: !offen.verlauf.length, aktion: () => useAva.getState().lvRueckgaengig() },
            { text: 'Wiederholen', symbol: 'wiederholen', tasten: 'Strg+Y', deaktiviert: !offen.zukunft.length, aktion: () => useAva.getState().lvWiederholen() },
          ],
          inhalt: (
            <>
              <button className="icon" onClick={() => useAva.getState().lvRueckgaengig()} disabled={!offen.verlauf.length} title="Rückgängig (Strg+Z)" aria-label="Rückgängig">
                <Symbol name="rueckgaengig" />
              </button>
              <button className="icon" onClick={() => useAva.getState().lvWiederholen()} disabled={!offen.zukunft.length} title="Wiederholen (Strg+Y)" aria-label="Wiederholen">
                <Symbol name="wiederholen" />
              </button>
            </>
          ),
        },
        { abstand: true },
        {
          id: 'suche',
          kuerzbar: true,
          inhalt: (
            <input
              className="ava-suche"
              type="search"
              placeholder="Suchen (OZ, Kurztext) …"
              aria-label="LV durchsuchen"
              value={suche}
              onChange={(e) => setSuche(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && suche) {
                  e.preventDefault();
                  e.stopPropagation();
                  sucheLeeren();
                }
              }}
            />
          ),
        },
      ]}
      mehr={() => [
        { text: 'Ausschneiden', titel: `${gegenstand} ausschneiden`, tasten: 'Strg+X', deaktiviert: !gewaehlt, hinweis: erstWaehlen, aktion: ausschneiden },
        { trenner: true },
        { text: 'Entfernen', titel: `${gegenstand} entfernen`, tasten: 'Entf', gefahr: true, deaktiviert: !gewaehlt, hinweis: gewaehlt ? undefined : 'Erst wählen', aktion: () => void loeschen() },
      ]}
    />
  );

  return (
    <>
      <AnsichtKarte
        buendig
        className="ava-lv"
        leiste={werkzeuge}
        fuss={
          <div className="ava-lv-fuss">
            <span className="ava-fuss-neben" title={`${positionsZahl} Positionen`}>
              {positionsZahl} Positionen
            </span>
            <span title="Kostenansatz netto">netto {euro(ka?.netto ?? 0)}</span>
            <span title={`Umsatzsteuer ${lv.kopf.mwst} %`}>
              USt {lv.kopf.mwst} % {euro(ka?.mwst ?? 0)}
            </span>
            <strong title="Kostenansatz brutto">brutto {euro(ka?.brutto ?? 0)}</strong>
            {problemIds.size > 0 && (
              <button
                className="small ava-oz-warnung ava-fuss-neben"
                aria-haspopup="menu"
                title={`${problemText} – zeigen oder neu nummerieren`}
                onClick={(e) =>
                  zeigeMenueAn(
                    e.currentTarget,
                    [
                      { text: 'Nächste auffällige OZ zeigen', symbol: 'ziel', titel: problemText, aktion: naechstesProblem },
                      { text: 'Neu nummerieren …', aktion: () => void lvNeuNummerieren() },
                    ],
                    problemText,
                  )
                }
              >
                <Symbol name="warnung" /> <span className="ava-oz-warnung-text">{problemText}</span>
              </button>
            )}
            {(ka?.ohnePreis ?? 0) > 0 && (
              <span className="muted ava-fuss-neben" title={`${ka!.ohnePreis} Position(en) ohne Preis im Kostenansatz`}>
                {ka!.ohnePreis} ohne Preis
              </span>
            )}
          </div>
        }
      >
        <div
          className="ava-lv-tabelle"
          ref={tabelle}
          tabIndex={0}
          onKeyDown={tasten}
          onContextMenu={tabellenMenue}
          aria-label="Leistungsverzeichnis – ↑/↓ wählen, F2 Kurztext ändern, Enter bearbeiten, Einfg neue Position, Entf entfernen, Kontextmenütaste für weitere Befehle"
        >
          <datalist id="ava-lv-einheiten">
            {EINHEITEN.map((x) => (
              <option key={x} value={x} />
            ))}
          </datalist>
          <table className="summary-table text felder fest waehlbar ava-lv-zeilen" style={{ '--ava-oz-breite': `${ozBreite(lv)}ch` } as React.CSSProperties}>
            <thead>
              <tr>
                <th className="ava-oz" title="Ordnungszahl">
                  OZ
                </th>
                <th>Kurztext</th>
                <th className="num">Menge</th>
                <th>Einheit</th>
                <th className="num" title="Einheitspreis des Kostenansatzes">EP Kostenansatz</th>
                <th className="num" title="Gesamtbetrag">GB</th>
                <th title="Art der Position">Art</th>
                <th title="Kostengruppe nach DIN 276">KG</th>
              </tr>
            </thead>
            <tbody>
              {sichtbar.map((z) => {
                const el = z.el;
                const aktiv = el.id === auswahl;
                const kl = `${aktiv ? 'selected ' : ''}${el.art === 'abschnitt' ? 'gruppe ' : ''}ava-z-${el.art}${el.art === 'hinweis' && el.vorbemerkung ? ' ava-z-vorbemerkung' : ''}`;
                const einzug = { paddingLeft: 4 + z.tiefe * 16 };
                // Zellen mit Feld: das Feld bringt die 4px Abstand selbst mit (Rand und Innenabstand)
                const einzugFeld = { paddingLeft: z.tiefe * 16 };
                if (el.art === 'position') {
                  const gb = s.positionen.get(el.id)?.get(0);
                  return (
                    <tr
                      key={el.id}
                      data-id={el.id}
                      className={`${kl}${zaehltInSumme(el.positionsart) ? '' : ' ava-z-ohne-summe'}`}
                      aria-selected={aktiv}
                      onClick={() => useAva.getState().setAuswahl(el.id)}
                      onContextMenu={(e) => zeilenMenue(e, z)}
                    >
                      {ozZelle(el.id, z.oz)}
                      <td style={bearbeitet === el.id ? einzugFeld : einzug} className="ava-kurztext" title={el.kurztext}>
                        {titelInhalt(el, `Kurztext ${z.oz}`, el.nachtrag ? <span className="marke ava-nach-text">NT {el.nachtrag}</span> : null)}
                      </td>
                      <td className="num">
                        <ZahlEingabe className="zelle" label={`Menge ${z.oz}`} wert={el.menge} onChange={(n) => aendern((l) => ({ ...l, elemente: aendereElement(l.elemente, el.id, (p) => ({ ...(p as Position), menge: n })) }))} />
                      </td>
                      <td>
                        <TextEingabe
                          className="zelle ava-einheit-feld"
                          label={`Einheit ${z.oz}`}
                          wert={el.einheit}
                          liste="ava-lv-einheiten"
                          onChange={(t) => aendern((l) => ({ ...l, elemente: aendereElement(l.elemente, el.id, (p) => ({ ...(p as Position), ...einheitPatch(t) })) }))}
                        />
                      </td>
                      <td className="num">
                        <ZahlEingabe
                          className="zelle"
                          label={`EP Kostenansatz ${z.oz}`}
                          wert={el.preise['0']?.ep ?? null}
                          stellen={2}
                          onChange={(n) => aendern((l) => ({ ...l, elemente: aendereElement(l.elemente, el.id, (p) => ({ ...(p as Position), preise: { ...(p as Position).preise, '0': { ...(p as Position).preise['0'], ep: n } } })) }))}
                        />
                      </td>
                      <td className="num">{gb !== undefined ? zahlDE(gb, 2) : ''}</td>
                      <td>{ART_KURZ[el.positionsart] ? <span className="marke">{ART_KURZ[el.positionsart]}</span> : null}</td>
                      <td>{el.kostengruppe}</td>
                    </tr>
                  );
                }
                if (el.art === 'abschnitt') {
                  const summe = s.abschnitte.get(el.id)?.get(0);
                  return (
                    <tr key={el.id} data-id={el.id} className={kl} aria-selected={aktiv} onClick={() => useAva.getState().setAuswahl(el.id)} onContextMenu={(e) => zeilenMenue(e, z)}>
                      {ozZelle(el.id, z.oz)}
                      <td style={bearbeitet === el.id ? einzugFeld : einzug} colSpan={4} title={el.kurztext}>
                        {titelInhalt(el, `Bezeichnung ${z.oz}`)}
                      </td>
                      <td className="num">{summe ? zahlDE(summe, 2) : ''}</td>
                      <td colSpan={2} />
                    </tr>
                  );
                }
                return (
                  <tr key={el.id} data-id={el.id} className={kl} aria-selected={aktiv} onClick={() => useAva.getState().setAuswahl(el.id)} onContextMenu={(e) => zeilenMenue(e, z)}>
                    <td className="ava-oz">{el.vorbemerkung ? 'VB' : 'H'}</td>
                    <td style={einzug} colSpan={7} className="ava-hinweis-text">
                      {el.kurztext}
                    </td>
                  </tr>
                );
              })}
              {zeilen.length > 0 && !sichtbar.length && (
                <tr className="leer">
                  <td colSpan={8} className="muted ava-leer-zelle">
                    Keine Treffer für „{suche.trim()}“.{' '}
                    <button className="small" onClick={sucheLeeren}>
                      Suche leeren
                    </button>
                  </td>
                </tr>
              )}
              {!zeilen.length && (
                <tr className="leer">
                  <td colSpan={8} className="muted ava-leer-zelle">
                    Das LV ist leer – mit „Abschnitt“ und „Position“ beginnen oder über „Hinzufügen“ › „Aus Vorlage …“ Positionen übernehmen.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </AnsichtKarte>
      <BreitenLeiste schluessel="ava:breite:eigenschaften" vorgabe={320} min={240} seite="rechts" titel="Breite der Eigenschaften">
        <Karte als="aside" titel="Eigenschaften" className="ava-panel-karte">
          <ElementPanel onZurueck={() => tabelle.current?.focus()} />
        </Karte>
      </BreitenLeiste>
      {bibliothek && (
        <Textbibliothek
          onClose={() => setBibliothek(null)}
          onUebernehmen={(v) => {
            if (v.art) return neu(v.art, { kurztext: v.kurztext, langtext: v.langtext });
            neu('position', { kurztext: v.kurztext, langtext: v.langtext, einheit: v.einheit ?? '', kostengruppe: v.kostengruppe, preise: v.richtpreis !== undefined ? { '0': { ep: v.richtpreis } } : {} });
          }}
        />
      )}
    </>
  );
}
