import type { Formattext, Lauf } from '../format/rtf';
import type { Lv, LvElement } from './modell';
import { aendereElement, durchlaufen } from './modell';

/** Suchen & Ersetzen im ganzen LV: Kurztexte (Bezeichnungen, Überschriften) und Langtexte */
export interface SuchOptionen {
  text: string;
  grossKlein: boolean;
  ganzesWort: boolean;
  kurztext: boolean;
  langtext: boolean;
}

export interface Treffer {
  id: string;
  kurztext: string;
  /** Fundstellen im Kurztext bzw. Langtext */
  imKurztext: number;
  imLangtext: number;
  /** Fundstellen im Langtext, die über eine Formatgrenze reichen (z. B. halb fett) – die ersetzt FABRIO nicht */
  ueberFormat: number;
  /** Ausschnitt um die erste Fundstelle */
  auszug: string;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Suchmuster; null bei leerem Suchtext. „Ganzes Wort“ grenzt an Buchstaben und Ziffern aller Sprachen ab (ä, ß …) */
export function suchMuster(o: Pick<SuchOptionen, 'text' | 'grossKlein' | 'ganzesWort'>): RegExp | null {
  if (!o.text) return null;
  const kern = escape(o.text);
  return new RegExp(o.ganzesWort ? `(?<![\\p{L}\\p{N}])${kern}(?![\\p{L}\\p{N}])` : kern, `gu${o.grossKlein ? '' : 'i'}`);
}

const zaehle = (s: string, m: RegExp) => (s.match(m) ?? []).length;

function auszugVon(text: string, m: RegExp): string {
  m.lastIndex = 0;
  const r = m.exec(text);
  m.lastIndex = 0;
  if (!r) return '';
  const von = Math.max(0, r.index - 30);
  const bis = Math.min(text.length, r.index + r[0].length + 30);
  return `${von > 0 ? '…' : ''}${text.slice(von, bis).replace(/\s+/g, ' ')}${bis < text.length ? '…' : ''}`;
}

/**
 * Fundstellen in einem Absatz – gesucht im zusammengesetzten Text (so greift „ganzes Wort“ auch an Formatgrenzen
 * richtig). Ersetzbar ist eine Fundstelle nur, wenn sie ganz in einem Lauf liegt; je Lauf die Spannen relativ zum Lauf.
 */
function absatzTreffer(laeufe: Lauf[], m: RegExp): { gesamt: number; jeLauf: [number, number][][] } {
  const text = laeufe.map((l) => l.text).join('');
  const starts: number[] = [];
  let pos = 0;
  for (const l of laeufe) {
    starts.push(pos);
    pos += l.text.length;
  }
  const jeLauf: [number, number][][] = laeufe.map(() => []);
  let gesamt = 0;
  m.lastIndex = 0;
  for (let r = m.exec(text); r; r = m.exec(text)) {
    // leerer Treffer kommt nicht vor (leerer Suchtext ergibt kein Muster) – sonst ein ganzes Zeichen weiter
    if (!r[0].length) {
      m.lastIndex += (text.codePointAt(m.lastIndex) ?? 0) > 0xffff ? 2 : 1;
      continue;
    }
    gesamt++;
    const von = r.index;
    const bis = r.index + r[0].length;
    const i = laeufe.findIndex((l, k) => von >= starts[k] && bis <= starts[k] + l.text.length && l.text.length > 0);
    if (i >= 0) jeLauf[i].push([von - starts[i], bis - starts[i]]);
  }
  m.lastIndex = 0;
  return { gesamt, jeLauf };
}

/** Fundstellen im Langtext: insgesamt und davon ersetzbar (ganz in einem Lauf) */
function langtextZaehlen(f: Formattext, m: RegExp): { gesamt: number; ersetzbar: number } {
  let gesamt = 0;
  let ersetzbar = 0;
  for (const a of f) {
    const t = absatzTreffer(a.laeufe, m);
    gesamt += t.gesamt;
    ersetzbar += t.jeLauf.reduce((n, x) => n + x.length, 0);
  }
  return { gesamt, ersetzbar };
}

const langtextAlsText = (f: Formattext) => f.map((a) => a.laeufe.map((l) => l.text).join('')).join(' ');

export function suchen(lv: Lv, o: SuchOptionen): Treffer[] {
  const m = suchMuster(o);
  if (!m) return [];
  const out: Treffer[] = [];
  for (const { el } of durchlaufen(lv.elemente)) {
    const imKurztext = o.kurztext ? zaehle(el.kurztext, m) : 0;
    const lang = o.langtext ? langtextZaehlen(el.langtext, m) : { gesamt: 0, ersetzbar: 0 };
    if (!imKurztext && !lang.gesamt) continue;
    out.push({
      id: el.id,
      kurztext: el.kurztext,
      imKurztext,
      imLangtext: lang.gesamt,
      ueberFormat: lang.gesamt - lang.ersetzbar,
      auszug: imKurztext ? auszugVon(el.kurztext, m) : auszugVon(langtextAlsText(el.langtext), m),
    });
  }
  return out;
}

/** Ersatztext wörtlich (ein „$1“ im Ersatz bleibt „$1“) */
const ersetzeIn = (s: string, m: RegExp, ersatz: string) => s.replace(m, () => ersatz);

/** Spannen [von, bis) in einem Text ersetzen (von hinten, damit die vorderen Versätze gelten) */
const spannenErsetzen = (text: string, spannen: [number, number][], ersatz: string) => [...spannen].reverse().reduce((t, [von, bis]) => t.slice(0, von) + ersatz + t.slice(bis), text);

function elementErsetzen(el: LvElement, o: SuchOptionen, m: RegExp, ersatz: string): LvElement {
  const kurztext = o.kurztext ? ersetzeIn(el.kurztext, m, ersatz) : el.kurztext;
  const langtext = o.langtext
    ? el.langtext.map((a) => {
        const { jeLauf } = absatzTreffer(a.laeufe, m);
        return jeLauf.some((x) => x.length) ? { ...a, laeufe: a.laeufe.map((l, i) => (jeLauf[i].length ? { ...l, text: spannenErsetzen(l.text, jeLauf[i], ersatz) } : l)) } : a;
      })
    : el.langtext;
  return { ...el, kurztext, langtext };
}

/**
 * Ersetzen in den Elementen `ids` (ohne: in allen Treffern). Ersetzt wird je Lauf, die Formatierung bleibt also; eine
 * Fundstelle über eine Formatgrenze bleibt stehen (in `suchen` als `ueberFormat` gezählt). Ergebnis: neues LV und die
 * Zahl der Ersetzungen.
 */
export function ersetzen(lv: Lv, o: SuchOptionen, ersatz: string, ids?: string[]): { lv: Lv; anzahl: number } {
  const m = suchMuster(o);
  if (!m) return { lv, anzahl: 0 };
  const ziele = suchen(lv, o).filter((t) => !ids || ids.includes(t.id));
  let elemente = lv.elemente;
  let anzahl = 0;
  for (const t of ziele) {
    anzahl += t.imKurztext + t.imLangtext - t.ueberFormat;
    elemente = aendereElement(elemente, t.id, (el) => elementErsetzen(el, o, m, ersatz));
  }
  return { lv: anzahl ? { ...lv, elemente } : lv, anzahl };
}
