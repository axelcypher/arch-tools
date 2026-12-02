import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { alsZahl } from '@core/dokumente/xlsx';
import { istRechnung, rechenausdruck } from '../lv/ausdruck';

/**
 * Begonnene, noch nicht übernommene Eingabe (Felder übernehmen erst beim Verlassen oder mit Enter). Bei offenem LV
 * zählt sie als ungespeicherte Änderung (●), damit Arkly beim Schließen „Änderungen speichern?“ fragt, auch wenn der
 * Cursor noch im Feld steht; *Speichern* übernimmt sie dann über `eingabeAbschliessen`.
 */
export const useEntwurf = create<{ offen: boolean }>(() => ({ offen: false }));
export const entwurfSetzen = (offen: boolean) => useEntwurf.getState().offen !== offen && useEntwurf.setState({ offen });

/** Entwurf des Felds beim Abbau zurücksetzen (ein Feld mit Fokus verschwindet, ohne den Fokus abzugeben) */
export function useEntwurfAufraeumen(fokus: React.MutableRefObject<boolean>) {
  useEffect(
    () => () => {
      if (fokus.current) entwurfSetzen(false);
    },
    [fokus],
  );
}

/** Zahl deutsch anzeigen */
export const zahlDE = (n: number | null | undefined, stellen?: number) =>
  n === null || n === undefined || !Number.isFinite(n) ? '' : n.toLocaleString('de-DE', stellen === undefined ? { maximumFractionDigits: 4 } : { minimumFractionDigits: stellen, maximumFractionDigits: stellen });

/** festgeschriebenes Feld: im Formular wie ein berechnetes (`.berechnet`), in der Tabelle als festes Zellenfeld */
const nurLesenKlasse = (className: string) => (/\bzelle\b/.test(className) ? ' zelle-fest' : ' berechnet');

/**
 * Zahlenfeld mit deutscher Schreibweise („1.234,5“). Übernommen wird beim Verlassen oder mit Enter; eine
 * ungültige Eingabe bleibt rot stehen, statt still verworfen zu werden. Ein Rechenausdruck („3,5*2,4+1,2“, „2 x 4,5“)
 * wird ausgerechnet – gerundet auf die angezeigten Stellen (ohne Angabe auf drei).
 */
export function ZahlEingabe({
  wert,
  onChange,
  stellen,
  leerErlaubt = true,
  className = '',
  title,
  placeholder,
  autoFocus,
  onEnter,
  label,
  nurLesen,
  beschreibung,
}: {
  wert: number | null | undefined;
  /** `false` zurück = abgewiesen (z. B. festgeschriebenes Auftrags-LV): das Feld zeigt wieder den gespeicherten Wert */
  onChange: (n: number | null) => unknown;
  stellen?: number;
  leerErlaubt?: boolean;
  className?: string;
  title?: string;
  placeholder?: string;
  autoFocus?: boolean;
  onEnter?: () => void;
  /** Beschriftung für Screenreader (aria-label), wo kein sichtbares Label steht */
  label?: string;
  /** nur anzeigen (z. B. festgeschriebene Angaben des Auftrags): wie ein berechnetes Feld, in der Tabelle ohne Tab-Stopp */
  nurLesen?: boolean;
  /** `id` eines Hinweises zum Feld (aria-describedby) */
  beschreibung?: string;
}) {
  const [text, setText] = useState(zahlDE(wert, stellen));
  const [fehler, setFehler] = useState(false);
  const fokus = useRef(false);
  // Esc: Verlassen des Felds danach übernimmt nichts (sonst käme der verworfene Text über den alten Zustand doch an)
  const verworfen = useRef(false);
  useEffect(() => {
    if (!fokus.current) setText(zahlDE(wert, stellen));
  }, [wert, stellen]);
  useEntwurfAufraeumen(fokus);
  const uebernehmen = () => {
    // unverändert angezeigter Wert: nichts übernehmen (sonst würde ein gerundet angezeigter Wert still gekürzt)
    if (text === zahlDE(wert, stellen)) {
      setFehler(false);
      return;
    }
    const t = text.trim().replace(/\s*(€|%|m²|m³|m)$/, '');
    if (!t) {
      if (leerErlaubt) {
        setFehler(false);
        if (wert !== null && wert !== undefined && onChange(null) === false) setText(zahlDE(wert, stellen));
      } else setFehler(true);
      return;
    }
    const ergebnis = istRechnung(t) ? rechenausdruck(t) : null;
    const n = alsZahl(t) ?? (ergebnis === null ? null : Number(ergebnis.toFixed(stellen ?? 3)));
    if (n === null) {
      setFehler(true);
      return;
    }
    setFehler(false);
    if (n !== wert && onChange(n) === false) {
      setText(zahlDE(wert, stellen));
      return;
    }
    setText(zahlDE(n, stellen));
  };
  return (
    <input
      className={`num ${className}${fehler ? ' feld-fehler' : ''}${nurLesen ? nurLesenKlasse(className) : ''}`}
      value={text}
      title={fehler ? 'Keine gültige Zahl – z. B. „1.234,56“ oder eine Rechnung wie „3,5*2,4+1,2“' : title}
      placeholder={placeholder}
      autoFocus={autoFocus}
      aria-label={label}
      readOnly={nurLesen}
      tabIndex={nurLesen && /\bzelle\b/.test(className) ? -1 : undefined}
      aria-describedby={beschreibung}
      inputMode="decimal"
      onFocus={(e) => {
        fokus.current = true;
        if (!nurLesen) e.target.select();
      }}
      onBlur={() => {
        fokus.current = false;
        entwurfSetzen(false);
        if (verworfen.current) {
          verworfen.current = false;
          return;
        }
        uebernehmen();
      }}
      onChange={(e) => {
        setText(e.target.value);
        entwurfSetzen(e.target.value !== zahlDE(wert, stellen));
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          uebernehmen();
          onEnter?.();
        } else if (e.key === 'Escape') {
          // geändertes Feld: Esc setzt nur das Feld zurück und schließt nicht zugleich den Dialog
          if (text !== zahlDE(wert, stellen) || fehler) e.preventDefault();
          setText(zahlDE(wert, stellen));
          setFehler(false);
          verworfen.current = true;
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

/** Textfeld, das beim Verlassen übernimmt (ein Schritt im Verlauf statt einer je Buchstabe) */
export function TextEingabe({
  wert,
  onChange,
  className = '',
  placeholder,
  title,
  mehrzeilig = false,
  zeilen = 3,
  liste,
  autoFocus,
  label,
  feld,
  startfokus,
  ungueltig,
  nurLesen,
  beschreibung,
}: {
  wert: string | undefined;
  /** `false` zurück = abgewiesen: das Feld zeigt wieder den gespeicherten Wert */
  onChange: (s: string) => unknown;
  className?: string;
  placeholder?: string;
  title?: string;
  mehrzeilig?: boolean;
  zeilen?: number;
  liste?: string;
  autoFocus?: boolean;
  /** Beschriftung für Screenreader (aria-label) */
  label?: string;
  /** Kennung zum Ansprechen per Tastatur (data-feld), z. B. „kurztext“ */
  feld?: string;
  /** erstes Feld eines Dialogs bzw. einer Einstellungsseite (data-startfokus) */
  startfokus?: boolean;
  /** Inhalt ungültig (aria-invalid) – das Aussehen setzt die Klasse, z. B. `feld-fehler` */
  ungueltig?: boolean;
  /** nur anzeigen (z. B. festgeschriebene Angaben des Auftrags): wie ein berechnetes Feld, in der Tabelle ohne Tab-Stopp */
  nurLesen?: boolean;
  /** `id` eines Hinweises zum Feld (aria-describedby) */
  beschreibung?: string;
}) {
  const [text, setText] = useState(wert ?? '');
  const fokus = useRef(false);
  const verworfen = useRef(false);
  useEffect(() => {
    if (!fokus.current) setText(wert ?? '');
  }, [wert]);
  useEntwurfAufraeumen(fokus);
  const props = {
    className: nurLesen ? className + nurLesenKlasse(className) : className,
    value: text,
    placeholder,
    title,
    autoFocus,
    'aria-label': label,
    'data-feld': feld,
    'data-startfokus': startfokus ? '' : undefined,
    'aria-invalid': ungueltig || undefined,
    readOnly: nurLesen,
    tabIndex: nurLesen && /\bzelle\b/.test(className) ? -1 : undefined,
    'aria-describedby': beschreibung,
    onFocus: () => {
      fokus.current = true;
    },
    onBlur: () => {
      fokus.current = false;
      entwurfSetzen(false);
      if (verworfen.current) {
        verworfen.current = false;
        return;
      }
      if (text !== (wert ?? '') && onChange(text) === false) setText(wert ?? '');
    },
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setText(e.target.value);
      entwurfSetzen(e.target.value !== (wert ?? ''));
    },
  };
  if (mehrzeilig) return <textarea {...props} rows={zeilen} />;
  return (
    <input
      {...props}
      list={liste}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          if (text !== (wert ?? '')) e.preventDefault();
          setText(wert ?? '');
          verworfen.current = true;
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

/** Datum (JJJJ-MM-TT) */
export function DatumEingabe({ wert, onChange, title, label }: { wert: string | undefined; onChange: (s: string | undefined) => void; title?: string; label?: string }) {
  return <input type="date" value={wert?.slice(0, 10) ?? ''} title={title} aria-label={label ?? title} onChange={(e) => onChange(e.target.value || undefined)} />;
}

/** Beschriftetes Feld */
export function Feld({ label, children, hinweis, breit }: { label: string; children: React.ReactNode; hinweis?: string; breit?: boolean }) {
  return (
    <label className={`field${breit ? ' feldraster-breit' : ''}`}>
      <span className="field-label">{label}</span>
      {children}
      {hinweis && <span className="field-hint">{hinweis}</span>}
    </label>
  );
}

/** Beschriftete schreibgeschützte Angabe (kein Feld): `div` mit `.field-label`, der Wert steht in der Höhe der Felder
 *  daneben; `zahl` für Beträge (rechtsbündig, Tabellenziffern wie in den Zahlenfeldern) */
export function Angabe({ label, children, zahl }: { label: string; children: React.ReactNode; zahl?: boolean }) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <span className={zahl ? 'feld-wert num' : 'feld-wert'}>{children}</span>
    </div>
  );
}

export const datumKurz = (iso: string | undefined) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
