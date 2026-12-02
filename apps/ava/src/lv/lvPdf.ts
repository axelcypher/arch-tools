/**
 * Leistungsverzeichnis als PDF (A4 hoch), wie es AVA-Programme drucken:
 *
 * - **Langtext-LV** (Leistungsbeschreibung mit Leistungsverzeichnis): Kurztext fett, darunter der formatierte Langtext,
 *   Menge, Einheit und Preisspalten in der letzten Zeile der Position.
 * - **Kurztext-LV**: eine Zeile je Position – zur Übersicht, ohne Preisspalten oder mit den Preisen eines Bieters.
 * - **Angebotsblankett**: Kurztext mit leeren Preisfeldern zum Ausfüllen, mit Bieterangaben und Unterschrift.
 *
 * Dazu das Deckblatt (Büro mit Logo, Bauvorhaben, Bauherr, Gewerk, LV-Nr., Termine, Angaben des Bieters), Kopf- und
 * Fußzeile mit „Seite x von y“, Summen je Abschnitt, Übertrag am Seitenende (bei Preisen) und die Zusammenstellung.
 * Die Angaben des Deckblatts stehen im LV-Kopf und damit in der LV-Datei; Büro, Logo und Bieterfelder kommen aus den
 * Einstellungen des Büros.
 *
 * Geschrieben wird mit den Standardschriften (Helvetica); Zeichen, die sie nicht kennen, ersetzt `pdfText`.
 */

import type { PDFFont, PDFImage, PDFPage, RGB } from 'pdf-lib';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { APP_NAMEN } from '@core/appNamen';
import type { Absatz, Formattext } from '../format/rtf';
import { alsText, FARBEN } from '../format/rtf';
import { pdfText } from '../abrechnung/pdfText';
import { datumDE } from '../abrechnung/pruefung';
import type { Abschnitt, Lv, LvElement, Position } from './modell';
import { ozFormat, zaehltInSumme } from './modell';
import { summen } from './rechnen';

/* ---------- Optionen ---------- */

export type LvDruckArt = 'langtext' | 'kurztext' | 'blankett';

/** Preisspalten: Felder zum Ausfüllen (für die Bieter), ohne Preisspalten oder die Preise eines Bieters (0 = Kostenansatz) */
export type LvDruckPreise = 'felder' | 'ohne' | number;

export interface LvDruckOptionen {
  art: LvDruckArt;
  preise: LvDruckPreise;
  deckblatt: boolean;
  /** Vorbemerkungen und Hinweise mit ihren Texten */
  hinweise: boolean;
  abschnittSummen: boolean;
  zusammenstellung: boolean;
  /** Übertrag am Seitenende und -anfang (nur mit Preisen eines Bieters) */
  uebertrag: boolean;
  /** Angaben des Bieters, Erklärung und Unterschrift (nur mit Feldern zum Ausfüllen) */
  bieterangaben: boolean;
}

export const DRUCK_ARTEN: { id: LvDruckArt; name: string; titel: string; text: string }[] = [
  { id: 'langtext', name: 'Langtext-LV', titel: 'Leistungsbeschreibung mit Leistungsverzeichnis', text: 'Kurz- und Langtexte, Menge und Preisspalten am Ende jeder Position' },
  { id: 'kurztext', name: 'Kurztext-LV', titel: 'Kurztext-Leistungsverzeichnis', text: 'eine Zeile je Position – zur Übersicht oder mit den Preisen eines Bieters' },
  { id: 'blankett', name: 'Blankett', titel: 'Angebotsblankett', text: 'Kurztexte mit leeren Preisfeldern, Angaben und Unterschrift des Bieters' },
];

/** Vorgaben einer Art (beim Wechsel der Art); was die Art nicht festlegt, bleibt */
export function optionenFuer(art: LvDruckArt, vorher?: LvDruckOptionen): LvDruckOptionen {
  const basis: LvDruckOptionen = vorher ?? { art, preise: 'felder', deckblatt: true, hinweise: true, abschnittSummen: true, zusammenstellung: true, uebertrag: true, bieterangaben: true };
  if (art === 'langtext') return { ...basis, art, preise: basis.preise === 'ohne' ? 'felder' : basis.preise, hinweise: true };
  if (art === 'kurztext') return { ...basis, art, preise: basis.preise === 'felder' ? 'ohne' : basis.preise, hinweise: false };
  return { ...basis, art, preise: 'felder', hinweise: false, bieterangaben: true };
}

/** Was tatsächlich gilt (Blankett immer mit Feldern; Übertrag nur mit Preisen; Bieterangaben nur mit Feldern) */
export function wirksam(o: LvDruckOptionen): LvDruckOptionen {
  const preise = o.art === 'blankett' ? 'felder' : o.preise;
  return {
    ...o,
    preise,
    abschnittSummen: o.abschnittSummen && preise !== 'ohne',
    zusammenstellung: o.zusammenstellung && preise !== 'ohne',
    uebertrag: o.uebertrag && typeof preise === 'number',
    bieterangaben: o.bieterangaben && preise === 'felder',
  };
}

/** Name der PDF-Datei ohne Endung, z. B. „P99 LV G13 Fliesen Langtext-LV“ */
export function pdfName(basis: string, o: LvDruckOptionen, lv: Lv): string {
  const w = wirksam(o);
  const art = DRUCK_ARTEN.find((a) => a.id === w.art)!.name;
  const preise = typeof w.preise === 'number' ? ` ${w.preise === 0 ? 'Kostenansatz' : (lv.bieter.find((b) => b.id === w.preise)?.name ?? `Bieter ${w.preise}`)}` : '';
  return `${basis} ${art}${preise}`
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/* ---------- Eingaben ---------- */

export interface LvPdfDaten {
  lv: Lv;
  optionen: LvDruckOptionen;
  /** Projekt aus der Projektdatei – Ersatz, wo der LV-Kopf leer ist */
  projekt: { code: string; name: string; vorhaben?: string; adresse?: string; bauherr?: string };
  /** Büro (mehrzeilig, erste Zeile = Name) */
  buero: string;
  logo?: { daten: Uint8Array } | null;
  /** Logo auch in der Kopfzeile jeder Seite */
  logoInKopf: boolean;
  /** Fußzeile links; leer = erste Zeile des Büros */
  fusszeile?: string;
  /** Beschriftungen der Bieterfelder (leer = weitere Zeile ohne Beschriftung) */
  bieterfelder: string[];
  /** Erklärung des Bieters über der Unterschrift */
  erklaerung: string;
}

/** Bauvorhaben, Bauherr usw. wie gedruckt: LV-Kopf, sonst Projekt */
export function deckblattAngaben(d: Pick<LvPdfDaten, 'lv' | 'projekt' | 'buero'>): [string, string][] {
  const k = d.lv.kopf;
  const name = k.projektName || d.projekt.vorhaben || d.projekt.name;
  // Projektbezeichnung ohne Zeilen, die nur den Namen wiederholen
  const bezeichnung = (k.projekt ?? '')
    .split('\n')
    .filter((z) => z.trim() && z.trim() !== name.trim())
    .join('\n');
  const vorhaben = [name, bezeichnung || (!k.projekt ? d.projekt.adresse : '')].filter(Boolean).join('\n');
  const termin = k.eroeffnung ? `${datumDE(k.eroeffnung)}${k.eroeffnung.length > 10 ? `, ${k.eroeffnung.slice(11, 16)} Uhr` : ''}` : '';
  const ausfuehrung = k.ausfuehrungVon || k.ausfuehrungBis ? [datumDE(k.ausfuehrungVon) || '…', datumDE(k.ausfuehrungBis) || '…'].join(' bis ') : '';
  return (
    [
      ['Bauvorhaben', vorhaben],
      ['Bauherr / Auftraggeber', k.auftraggeber || d.projekt.bauherr || ''],
      ['Aufgestellt von', k.ersteller || (d.buero.split('\n')[0] ?? '')],
      ['Vergabeart', k.vergabeart ?? ''],
      ['Datum des LV', datumDE(k.datum)],
      ['Angebotsabgabe', termin],
      ['Ort der Angebotsabgabe', k.abgabeort ?? ''],
      ['Bindefrist bis', datumDE(k.bindefrist)],
      ['Ausführung', ausfuehrung],
    ] as [string, string][]
  ).filter(([, v]) => v.trim());
}

/* ---------- Logo ---------- */

function logoEinbetten(doc: PDFDocument, b: Uint8Array): Promise<PDFImage> {
  if (b[0] === 0x89 && b[1] === 0x50) return doc.embedPng(b);
  if (b[0] === 0xff && b[1] === 0xd8) return doc.embedJpg(b);
  return Promise.reject(new Error('kein PNG- oder JPG-Bild'));
}

/** Lässt sich das Logo einbetten? null = ja, sonst der Grund (für die Meldung im Dialog) */
export async function logoPruefen(b: Uint8Array): Promise<string | null> {
  try {
    await logoEinbetten(await PDFDocument.create(), b);
    return null;
  } catch (e) {
    return e instanceof Error && e.message === 'kein PNG- oder JPG-Bild' ? 'Das Logo ist kein PNG- oder JPG-Bild.' : 'Das Logo ist beschädigt und lässt sich nicht lesen.';
  }
}

/* ---------- Seite und Schrift ---------- */

const A4: [number, number] = [595.28, 841.89];
const MM = 72 / 25.4;
const LINKS = 20 * MM;
const RECHTS = A4[0] - 15 * MM;
const BREITE = RECHTS - LINKS;
const KOPF_UNTEN = A4[1] - 19 * MM;
const FUSS = 17 * MM;
const SCHWARZ = rgb(0, 0, 0);
const GRAU = rgb(0.38, 0.38, 0.38);
const LINIE = rgb(0.72, 0.72, 0.72);

interface Schriften {
  normal: PDFFont;
  fett: PDFFont;
  kursiv: PDFFont;
  fettKursiv: PDFFont;
}

const zahl = (n: number, stellen: number) => n.toLocaleString('de-DE', { minimumFractionDigits: stellen, maximumFractionDigits: stellen });
const hexRgb = (hex: string) => rgb(parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255);
const FARBE = new Map(FARBEN.map((f) => [f.index, hexRgb(f.rgb)]));

/** Spalten der LV-Tabelle (x-Werte in pt) */
interface Spalten {
  oz: number;
  text: number;
  /** rechter Rand des Kurztexts (vor der Menge) */
  textEnde: number;
  /** rechter Rand des Langtexts */
  langEnde: number;
  menge: number;
  einheit: number;
  ep: number;
  gb: number;
  mitPreisen: boolean;
}

function spaltenFuer(mitPreisen: boolean): Spalten {
  const gb = RECHTS - 25 * MM;
  const ep = gb - 22 * MM;
  const einheit = mitPreisen ? ep - 12 * MM : RECHTS - 12 * MM;
  const menge = einheit - 21 * MM;
  return { oz: LINKS, text: LINKS + 21 * MM, textEnde: menge - 2 * MM, langEnde: mitPreisen ? ep - 3 * MM : RECHTS, menge, einheit, ep, gb, mitPreisen };
}

/* ---------- formatierter Text ---------- */

interface Teil {
  text: string;
  font: PDFFont;
  farbe: RGB;
  unter: boolean;
  /** Feld zum Ausfüllen (leere Textergänzung des Bieters) */
  feld?: boolean;
  breite: number;
}

interface TextZeile {
  teile: (Teil & { x: number })[];
  /** Aufzählungszeichen bzw. Nummer (nur erste Zeile eines Listenabsatzes) */
  marke?: { text: string; x: number };
}

const FELD_BREITE = 32 * MM;

function schriftFuer(s: Schriften, fett?: boolean, kursiv?: boolean) {
  return fett && kursiv ? s.fettKursiv : fett ? s.fett : kursiv ? s.kursiv : s.normal;
}

/** Wörter (zusammenhängende Teile ohne Leerraum) und Leerräume eines Absatzes */
function stuecke(a: Absatz, s: Schriften, size: number): Teil[][] {
  const woerter: Teil[][] = [];
  let wort: Teil[] = [];
  const schliessen = () => {
    if (wort.length) woerter.push(wort);
    wort = [];
  };
  for (const l of a.laeufe) {
    const font = schriftFuer(s, l.fett, l.kursiv);
    const farbe = (l.farbe && FARBE.get(l.farbe)) || SCHWARZ;
    if (l.ergaenzung && !l.text.trim()) {
      schliessen();
      woerter.push([{ text: '', font, farbe, unter: false, feld: true, breite: FELD_BREITE }]);
      continue;
    }
    for (const m of pdfText(l.text, font).matchAll(/\s+|\S+/g)) {
      const t = m[0];
      if (/^\s/.test(t)) {
        schliessen();
        woerter.push([{ text: ' ', font, farbe, unter: !!l.unterstrichen, breite: font.widthOfTextAtSize(' ', size) }]);
      } else wort.push({ text: t, font, farbe, unter: !!l.unterstrichen, breite: font.widthOfTextAtSize(t, size) });
    }
  }
  schliessen();
  return woerter;
}

/** Absatz in Zeilen der Breite `breite` umbrechen (x relativ zum Textanfang) */
export function absatzUmbrechen(a: Absatz, s: Schriften, size: number, breite: number, nummer?: number): TextZeile[] {
  const einzug = a.liste ? 5 * MM : Math.min((a.einzug ?? 0) / 20, breite / 2);
  const nutzbar = Math.max(20, breite - einzug);
  const zeilen: TextZeile[] = [];
  let teile: (Teil & { x: number })[] = [];
  let x = 0;
  const neu = () => {
    while (teile.length && teile[teile.length - 1].text === ' ') x -= teile.pop()!.breite;
    zeilen.push({ teile });
    teile = [];
    x = 0;
  };
  for (const wort of stuecke(a, s, size)) {
    if (wort.length === 1 && wort[0].text === ' ' && !wort[0].feld) {
      if (teile.length) {
        teile.push({ ...wort[0], x: einzug + x });
        x += wort[0].breite;
      }
      continue;
    }
    const w = wort.reduce((n, t) => n + t.breite, 0);
    if (x + w > nutzbar && teile.length) neu();
    if (w > nutzbar) {
      // überlanges Wort Zeichen für Zeichen trennen
      for (const t of wort) {
        let rest = t.text;
        while (rest) {
          let n = rest.length;
          while (n > 1 && x + t.font.widthOfTextAtSize(rest.slice(0, n), size) > nutzbar) n--;
          const stueck = rest.slice(0, n);
          const b = t.font.widthOfTextAtSize(stueck, size);
          if (x + b > nutzbar && teile.length) neu();
          teile.push({ ...t, text: stueck, breite: b, x: einzug + x });
          x += b;
          rest = rest.slice(n);
        }
      }
      continue;
    }
    for (const t of wort) {
      teile.push({ ...t, x: einzug + x });
      x += t.breite;
    }
  }
  neu();
  if (a.liste) zeilen[0].marke = { text: a.liste === 'punkt' ? '•' : `${nummer ?? 1}.`, x: 0 };
  return zeilen;
}

/** Langtext in Zeilen (Nummern der Listen fortlaufend, neu nach jedem Absatz ohne Nummer) */
function langtextZeilen(f: Formattext, s: Schriften, size: number, breite: number): TextZeile[] {
  const out: TextZeile[] = [];
  let nr = 0;
  for (const a of f) {
    nr = a.liste === 'nummer' ? nr + 1 : 0;
    out.push(...absatzUmbrechen(a, s, size, breite, nr));
  }
  while (out.length && !out[out.length - 1].teile.length && !out[out.length - 1].marke) out.pop();
  return out;
}

function zeileZeichnen(seite: PDFPage, z: TextZeile, x0: number, grund: number, size: number, s: Schriften) {
  if (z.marke) seite.drawText(pdfText(z.marke.text, s.normal), { x: x0 + z.marke.x, y: grund, size, font: s.normal, color: SCHWARZ });
  for (const t of z.teile) {
    if (t.feld) {
      seite.drawLine({ start: { x: x0 + t.x, y: grund - 1 }, end: { x: x0 + t.x + t.breite - 2, y: grund - 1 }, thickness: 0.5, color: GRAU, dashArray: [1, 1.5] });
      continue;
    }
    if (t.text !== ' ') seite.drawText(t.text, { x: x0 + t.x, y: grund, size, font: t.font, color: t.farbe });
    if (t.unter) seite.drawLine({ start: { x: x0 + t.x, y: grund - 1.2 }, end: { x: x0 + t.x + t.breite, y: grund - 1.2 }, thickness: 0.5, color: t.farbe });
  }
}

/* ---------- Blöcke und Seitenfluss ---------- */

interface Block {
  /** Höhe in pt */
  h: number;
  /** zeichnet ab der Oberkante `oben` */
  zeichne: (seite: PDFPage, oben: number) => void;
  /** nicht vom nächsten Block trennen */
  mitNaechstem?: boolean;
  /** Betrag, der nach diesem Block zum Übertrag zählt */
  betrag?: number;
  /** vor diesem Block eine neue Seite */
  neueSeite?: boolean;
}

type Phase = 'deckblatt' | 'lv' | 'zusammenstellung';

class Fluss {
  seiten: PDFPage[] = [];
  private seite: PDFPage | null = null;
  private y = 0;
  private uebertrag = 0;
  private hatBetrag = false;

  constructor(
    private readonly doc: PDFDocument,
    private readonly kopf: (seite: PDFPage, phase: Phase) => number,
    private readonly uebertragZeile: ((seite: PDFPage, oben: number, betrag: number) => void) | null,
  ) {}

  private unten(phase: Phase) {
    return FUSS + 5 * MM + (phase === 'lv' && this.uebertragZeile ? 7 * MM : 0);
  }

  private neueSeite(phase: Phase) {
    const alt = this.seite;
    if (alt && phase === 'lv' && this.uebertragZeile && this.hatBetrag) this.uebertragZeile(alt, this.y - 1.5 * MM, this.uebertrag);
    this.seite = this.doc.addPage(A4);
    this.seiten.push(this.seite);
    this.y = this.kopf(this.seite, phase);
    if (alt && phase === 'lv' && this.uebertragZeile && this.hatBetrag) {
      this.uebertragZeile(this.seite, this.y, this.uebertrag);
      this.y -= 7 * MM;
    }
  }

  setze(bloecke: Block[], phase: Phase) {
    if (phase !== 'lv') this.hatBetrag = false;
    for (let i = 0; i < bloecke.length; i++) {
      const b = bloecke[i];
      if (!this.seite || b.neueSeite) this.neueSeite(phase);
      let kette = b.h;
      for (let k = i; bloecke[k].mitNaechstem && k + 1 < bloecke.length && !bloecke[k + 1].neueSeite; k++) kette += bloecke[k + 1].h;
      const frei = this.y - this.unten(phase);
      const ganzeSeite = A4[1] - 40 * MM - this.unten(phase);
      if (b.h > frei || (kette > frei && kette <= ganzeSeite)) this.neueSeite(phase);
      b.zeichne(this.seite!, this.y);
      this.y -= b.h;
      if (b.betrag !== undefined) {
        this.uebertrag += b.betrag;
        this.hatBetrag = true;
      }
    }
  }

  /** Abschnitt in neuer Phase beginnt auf einer neuen Seite */
  phaseBeginnen() {
    this.seite = null;
  }
}

/* ---------- Erzeugen ---------- */

export async function lvPdf(d: LvPdfDaten): Promise<Uint8Array> {
  const o = wirksam(d.optionen);
  const lv = d.lv;
  const k = lv.kopf;
  const art = DRUCK_ARTEN.find((a) => a.id === o.art)!;
  const bieterId = typeof o.preise === 'number' ? o.preise : null;
  const bieter = bieterId !== null ? lv.bieter.find((b) => b.id === bieterId) : undefined;
  const sum = summen(lv);
  const bs = bieterId !== null ? sum.bieter.get(bieterId) : undefined;
  const waehrung = !k.waehrung || k.waehrung === 'EUR' ? '€' : k.waehrung;

  const doc = await PDFDocument.create();
  doc.setTitle(`${art.name} ${k.bezeichnung}`.trim());
  doc.setSubject([d.projekt.code, k.projektName || d.projekt.vorhaben || d.projekt.name].filter(Boolean).join(' '));
  doc.setCreator(APP_NAMEN.ava.name);
  doc.setProducer(APP_NAMEN.ava.name);
  doc.setLanguage('de-DE');
  const s: Schriften = {
    normal: await doc.embedFont(StandardFonts.Helvetica),
    fett: await doc.embedFont(StandardFonts.HelveticaBold),
    kursiv: await doc.embedFont(StandardFonts.HelveticaOblique),
    fettKursiv: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
  };
  // ein unbrauchbares Logo verhindert das PDF nicht (der Dialog meldet es vorher über `logoPruefen`)
  const logo = d.logo?.daten.length ? await logoEinbetten(doc, d.logo.daten).catch(() => null) : null;
  const txt = (seite: PDFPage, t: string, x: number, y: number, size: number, font = s.normal, color: RGB = SCHWARZ) => seite.drawText(pdfText(t, font), { x, y, size, font, color });
  const breiteVon = (t: string, size: number, font = s.normal) => font.widthOfTextAtSize(pdfText(t, font), size);
  const rechtsbuendig = (seite: PDFPage, t: string, rechts: number, y: number, size: number, font = s.normal, color: RGB = SCHWARZ) =>
    txt(seite, t, rechts - breiteVon(t, size, font), y, size, font, color);
  const textZeilen = (t: string, size: number, breite: number, fett = false): TextZeile[] => {
    const z = t.split('\n').flatMap((zeile) => absatzUmbrechen({ laeufe: [{ text: zeile, fett }] }, s, size, breite));
    return z.length ? z : [{ teile: [] }];
  };
  const feldLinie = (seite: PDFPage, x1: number, x2: number, grund: number) =>
    seite.drawLine({ start: { x: x1, y: grund - 1 }, end: { x: x2, y: grund - 1 }, thickness: 0.5, color: GRAU, dashArray: [1, 1.5] });
  const logoZeichnen = (seite: PDFPage, rechts: number, oben: number, maxB: number, maxH: number) => {
    if (!logo) return 0;
    const f = Math.min(maxB / logo.width, maxH / logo.height);
    const b = logo.width * f;
    const h = logo.height * f;
    seite.drawImage(logo, { x: rechts - b, y: oben - h, width: b, height: h });
    return b;
  };

  const sp = spaltenFuer(o.preise !== 'ohne');
  const kopfLinks = [d.projekt.code, k.projektName || d.projekt.vorhaben || d.projekt.name].filter(Boolean).join(' ');
  const kopfRechts = [k.bezeichnung, k.nummer ? `LV-Nr. ${k.nummer}` : ''].filter(Boolean).join(' · ');

  /** Kopfzeile; liefert die Oberkante des Inhalts */
  const kopf = (seite: PDFPage, phase: Phase): number => {
    if (phase === 'deckblatt') return A4[1] - 15 * MM;
    const oben = A4[1] - 10 * MM;
    const logoB = d.logoInKopf ? logoZeichnen(seite, RECHTS, oben + 1 * MM, 32 * MM, 7.5 * MM) : 0;
    const rechts = RECHTS - (logoB ? logoB + 4 * MM : 0);
    txt(seite, kopfLinks, LINKS, oben - 3.2 * MM, 8, s.normal, GRAU);
    txt(seite, `${art.name}${bieter ? ` – ${bieterId === 0 ? 'Kostenansatz' : bieter.name}` : ''}`, LINKS, oben - 7 * MM, 9, s.fett);
    rechtsbuendig(seite, kopfRechts, rechts, oben - 7 * MM, 9, s.fett);
    seite.drawLine({ start: { x: LINKS, y: KOPF_UNTEN }, end: { x: RECHTS, y: KOPF_UNTEN }, thickness: 0.5, color: LINIE });
    if (phase !== 'lv') return KOPF_UNTEN - 6 * MM;
    const y = KOPF_UNTEN - 5 * MM;
    txt(seite, 'OZ', sp.oz, y, 8, s.fett);
    txt(seite, 'Leistungsbeschreibung', sp.text, y, 8, s.fett);
    rechtsbuendig(seite, 'Menge', sp.einheit - 1.5 * MM, y, 8, s.fett);
    txt(seite, 'ME', sp.einheit + 1 * MM, y, 8, s.fett);
    if (sp.mitPreisen) {
      rechtsbuendig(seite, `EP ${waehrung}`, sp.gb - 1.5 * MM, y, 8, s.fett);
      rechtsbuendig(seite, `GB ${waehrung}`, RECHTS, y, 8, s.fett);
    }
    seite.drawLine({ start: { x: LINKS, y: y - 2 * MM }, end: { x: RECHTS, y: y - 2 * MM }, thickness: 0.6, color: SCHWARZ });
    return y - 6.5 * MM;
  };

  const uebertragZeile = o.uebertrag
    ? (seite: PDFPage, oben: number, betrag: number) => {
        const g = oben - 4 * MM;
        seite.drawLine({ start: { x: sp.ep, y: oben - 0.5 * MM }, end: { x: RECHTS, y: oben - 0.5 * MM }, thickness: 0.4, color: LINIE });
        rechtsbuendig(seite, 'Übertrag', sp.gb - 1.5 * MM, g, 8.5, s.fett);
        rechtsbuendig(seite, zahl(betrag, 2), RECHTS, g, 8.5, s.fett);
      }
    : null;

  const fluss = new Fluss(doc, kopf, uebertragZeile);

  /* ----- Deckblatt ----- */
  if (o.deckblatt) {
    const bl: Block[] = [];
    const bueroZeilen = d.buero.split('\n').filter((z) => z.trim());
    bl.push({
      h: 28 * MM,
      zeichne: (seite, oben) => {
        bueroZeilen.slice(0, 6).forEach((z, i) => txt(seite, z, LINKS, oben - 4 * MM - i * 4 * MM, i === 0 ? 10 : 8.5, i === 0 ? s.fett : s.normal, i === 0 ? SCHWARZ : GRAU));
        logoZeichnen(seite, RECHTS, oben, 60 * MM, 22 * MM);
      },
    });
    const titelZeilen = textZeilen(k.bezeichnung || 'Leistungsverzeichnis', 20, BREITE, true);
    bl.push({
      h: 10 * MM + titelZeilen.length * 8.5 * MM + (k.nummer ? 7 * MM : 0) + 6 * MM,
      zeichne: (seite, oben) => {
        txt(seite, art.titel, LINKS, oben - 5 * MM, 11, s.fett, GRAU);
        titelZeilen.forEach((z, i) => zeileZeichnen(seite, z, LINKS, oben - 14 * MM - i * 8.5 * MM, 20, s));
        const y = oben - 14 * MM - (titelZeilen.length - 1) * 8.5 * MM;
        if (k.nummer) txt(seite, `LV-Nr. ${k.nummer}`, LINKS, y - 7.5 * MM, 11, s.normal);
        seite.drawLine({ start: { x: LINKS, y: y - (k.nummer ? 11 : 4.5) * MM }, end: { x: RECHTS, y: y - (k.nummer ? 11 : 4.5) * MM }, thickness: 0.8, color: SCHWARZ });
      },
    });
    const angaben = deckblattAngaben(d);
    if (bieter) angaben.push([bieterId === 0 ? 'Preise' : 'Bieter', bieterId === 0 ? 'Kostenansatz' : [bieter.name, bieter.anschrift ?? ''].filter(Boolean).join('\n')]);
    // je Zeile ein Block: auch ein sehr langer Wert bricht sauber auf die nächste Seite um
    for (const [label, wert] of angaben) {
      const zeilen = textZeilen(wert, 10, BREITE - 48 * MM);
      zeilen.forEach((z, i) =>
        bl.push({
          h: 4.4 * MM + (i === zeilen.length - 1 ? 1.6 * MM : 0),
          mitNaechstem: i < zeilen.length - 1 && zeilen.length <= 6,
          zeichne: (seite, oben) => {
            if (i === 0) txt(seite, label, LINKS, oben - 3.6 * MM, 9, s.normal, GRAU);
            zeileZeichnen(seite, z, LINKS + 48 * MM, oben - 3.6 * MM, 10, s);
          },
        }),
      );
    }
    // Summen eines Bieters
    if (bs && bieter) {
      bl.push(ueberschriftBlock(bieterId === 0 ? 'Summe Kostenansatz' : 'Angebotssumme'));
      for (const [l, v, fett] of summenZeilen(bieter.nachlass ?? 0, bs)) bl.push(betragsBlock(l, v, fett));
    }
    // Angaben des Bieters zum Ausfüllen
    if (o.bieterangaben) {
      bl.push(ueberschriftBlock('Angaben des Bieters'));
      for (const label of d.bieterfelder.length ? d.bieterfelder : ['Firma']) {
        bl.push({
          h: 7 * MM,
          mitNaechstem: true,
          zeichne: (seite, oben) => {
            if (label.trim()) txt(seite, label, LINKS, oben - 5.4 * MM, 9, s.normal, GRAU);
            feldLinie(seite, LINKS + 48 * MM, RECHTS, oben - 5.4 * MM);
          },
        });
      }
      bl.push({ h: 3 * MM, zeichne: () => undefined });
      for (const [l, rest] of [
        ['Angebotssumme netto', waehrung],
        ['Nachlass ohne Bedingungen', '%'],
        ['Summe netto nach Nachlass', waehrung],
        [`zzgl. ${zahl(k.mwst, k.mwst % 1 ? 1 : 0)} % Umsatzsteuer`, waehrung],
        ['Angebotssumme brutto', waehrung],
        ['Skonto', '% bei Zahlung innerhalb von            Werktagen'],
      ] as [string, string][]) {
        bl.push({
          h: 6.8 * MM,
          mitNaechstem: true,
          zeichne: (seite, oben) => {
            const g = oben - 5 * MM;
            txt(seite, l, LINKS, g, 9.5, l.includes('brutto') ? s.fett : s.normal);
            if (l === 'Skonto') {
              feldLinie(seite, LINKS + 48 * MM, LINKS + 68 * MM, g);
              txt(seite, '% bei Zahlung innerhalb von', LINKS + 70 * MM, g, 9.5);
              const x = LINKS + 70 * MM + breiteVon('% bei Zahlung innerhalb von', 9.5) + 2 * MM;
              feldLinie(seite, x, x + 16 * MM, g);
              txt(seite, 'Werktagen', x + 18 * MM, g, 9.5);
            } else {
              feldLinie(seite, LINKS + 48 * MM, RECHTS - 8 * MM, g);
              txt(seite, rest, RECHTS - 6 * MM, g, 9.5);
            }
          },
        });
      }
      if (d.erklaerung.trim()) {
        const z = textZeilen(d.erklaerung, 9, BREITE);
        bl.push({ h: 2 * MM, mitNaechstem: true, zeichne: () => undefined });
        z.forEach((zz, i) => bl.push({ h: 4.2 * MM, mitNaechstem: i >= z.length - 2, zeichne: (seite, oben) => zeileZeichnen(seite, zz, LINKS, oben - 3.3 * MM, 9, s) }));
      }
      bl.push(unterschriftBlock());
    }
    fluss.setze(bl, 'deckblatt');
  }

  /* ----- Leistungsverzeichnis ----- */
  const ebenen = lv.ozMaske.ebenen.filter((e) => e.aktiv);
  const ozVon = new Map<string, string>();
  const ozRek = (liste: LvElement[], tiefe: number, praefix: string[]) => {
    for (const el of liste) {
      if (el.art === 'abschnitt') {
        const teil = ozFormat(el.oz, ebenen[tiefe]?.stellen ?? 2);
        ozVon.set(el.id, [...praefix, teil].join('.'));
        ozRek(el.kinder, tiefe + 1, [...praefix, teil]);
      } else if (el.art === 'position') ozVon.set(el.id, [...praefix, ozFormat(el.oz, lv.ozMaske.position.stellen)].join('.'));
    }
  };
  ozRek(lv.elemente, 0, []);

  const lvBloecke: Block[] = [];
  const lang = o.art === 'langtext';
  const LT = 8.5; // Langtext
  const KT = 9; // Kurztext
  const zh = (size: number) => size * 1.32;

  const preisZellen = (seite: PDFPage, el: Position, grund: number) => {
    const p = bieterId !== null ? el.preise[String(bieterId)] : undefined;
    const menge = p?.menge ?? el.menge;
    if (menge !== null && menge !== undefined) rechtsbuendig(seite, zahl(menge, 3), sp.einheit - 1.5 * MM, grund, KT);
    txt(seite, el.einheit, sp.einheit + 1 * MM, grund, KT);
    if (!sp.mitPreisen) return;
    const nurEp = !zaehltInSumme(el.positionsart);
    if (o.preise === 'felder') {
      feldLinie(seite, sp.ep + 2 * MM, sp.gb - 1.5 * MM, grund);
      if (nurEp) rechtsbuendig(seite, 'nur EP', RECHTS, grund, 8, s.kursiv, GRAU);
      else feldLinie(seite, sp.gb + 2 * MM, RECHTS, grund);
      return;
    }
    // Pauschalpreis: der Gesamtbetrag ist der Pauschalbetrag (wie in `gesamtbetrag`), nicht Menge × EP
    const ep = p?.ep;
    if (p?.pauschal != null) rechtsbuendig(seite, 'pauschal', sp.gb - 1.5 * MM, grund, 8, s.kursiv, GRAU);
    else if (ep !== null && ep !== undefined) rechtsbuendig(seite, zahl(ep, 2), sp.gb - 1.5 * MM, grund, KT);
    const gb = sum.positionen.get(el.id)?.get(bieterId!);
    if (nurEp) rechtsbuendig(seite, gb !== undefined ? `(${zahl(gb, 2)})` : 'nur EP', RECHTS, grund, 8, s.kursiv, GRAU);
    else if (gb !== undefined) rechtsbuendig(seite, zahl(gb, 2), RECHTS, grund, KT);
  };

  const merkmal = (el: Position): string => {
    const teile: string[] = [];
    if (el.positionsart === 'bedarf') teile.push('Bedarfsposition (Gesamtbetrag nicht in der Summe)');
    if (el.positionsart === 'wahl') teile.push(`Wahlposition (Gesamtbetrag nicht in der Summe)${el.bezug && ozVon.get(el.bezug) ? ` zu ${ozVon.get(el.bezug)}` : ''}`);
    if (el.positionsart === 'grund') teile.push('Grundposition');
    if (el.positionsart === 'zulage') teile.push(`Zulage${el.bezug && ozVon.get(el.bezug) ? ` zu ${ozVon.get(el.bezug)}` : ''}`);
    if (el.stundenlohn) teile.push('Stundenlohnarbeiten');
    if (el.nachtrag) teile.push(`Nachtrag ${el.nachtrag} (nicht in der Angebotssumme)`);
    return teile.join(' · ');
  };

  const zaehltFuerUebertrag = (el: Position) => !el.nachtrag && zaehltInSumme(el.positionsart);

  const position = (el: Position) => {
    const oz = ozVon.get(el.id) ?? el.oz;
    const kurz = textZeilen(el.kurztext || '(ohne Kurztext)', KT, sp.textEnde - sp.text, true);
    const m = merkmal(el);
    const lt = lang && el.langtext.length > 0 && alsText(el.langtext).trim() !== el.kurztext.trim() ? langtextZeilen(el.langtext, s, LT, sp.langEnde - sp.text) : [];
    const gb = bieterId !== null && zaehltFuerUebertrag(el) ? sum.positionen.get(el.id)?.get(bieterId) : undefined;
    const bloecke: Block[] = [];
    kurz.forEach((z, i) =>
      bloecke.push({
        h: zh(KT),
        mitNaechstem: true,
        zeichne: (seite, oben) => {
          const g = oben - KT;
          if (i === 0) txt(seite, oz, sp.oz, g, KT, s.fett);
          zeileZeichnen(seite, z, sp.text, g, KT, s);
          if (i === 0 && !lang) preisZellen(seite, el, g);
        },
      }),
    );
    if (m) bloecke.push({ h: zh(7.5), mitNaechstem: true, zeichne: (seite, oben) => txt(seite, m, sp.text, oben - 7.5, 7.5, s.kursiv, GRAU) });
    if (lang) {
      lt.forEach((z, i) =>
        bloecke.push({
          h: zh(LT),
          // Kurztext mit den ersten beiden Zeilen zusammen; die letzte Zeile mit der Preiszeile
          mitNaechstem: i < 1 || i === lt.length - 1,
          zeichne: (seite, oben) => zeileZeichnen(seite, z, sp.text, oben - LT, LT, s),
        }),
      );
      bloecke.push({ h: zh(KT) + 1.5 * MM, zeichne: (seite, oben) => preisZellen(seite, el, oben - 1.5 * MM - KT), betrag: gb });
    } else bloecke[bloecke.length - 1].betrag = gb;
    bloecke[bloecke.length - 1].mitNaechstem = false;
    // Abstand nach der Position
    bloecke[bloecke.length - 1].h += lang ? 3.5 * MM : 1.4 * MM;
    lvBloecke.push(...bloecke);
  };

  const hinweis = (el: LvElement & { art: 'hinweis' }) => {
    const vorher = lvBloecke.length;
    if (el.kurztext.trim()) {
      const z = textZeilen(el.kurztext, KT, RECHTS - sp.text, true);
      z.forEach((zz) => lvBloecke.push({ h: zh(KT), mitNaechstem: true, zeichne: (seite, oben) => zeileZeichnen(seite, zz, sp.text, oben - KT, KT, s) }));
    }
    const lt = langtextZeilen(el.langtext, s, LT, RECHTS - sp.text);
    lt.forEach((zz, i) => lvBloecke.push({ h: zh(LT), mitNaechstem: i < 1, zeichne: (seite, oben) => zeileZeichnen(seite, zz, sp.text, oben - LT, LT, s) }));
    if (lvBloecke.length > vorher) {
      lvBloecke[lvBloecke.length - 1].mitNaechstem = false;
      lvBloecke[lvBloecke.length - 1].h += 3 * MM;
    }
  };

  const abschnitt = (el: Abschnitt, tiefe: number) => {
    const oz = ozVon.get(el.id) ?? el.oz;
    const size = tiefe === 0 ? 11 : 10;
    const z = textZeilen(el.kurztext || '(ohne Bezeichnung)', size, RECHTS - sp.text, true);
    z.forEach((zz, i) =>
      lvBloecke.push({
        h: zh(size) + (i === 0 ? 3 * MM : 0),
        mitNaechstem: true,
        zeichne: (seite, oben) => {
          const g = oben - size - (i === 0 ? 3 * MM : 0);
          if (i === 0) txt(seite, oz, sp.oz, g, size, s.fett);
          zeileZeichnen(seite, zz, sp.text, g, size, s);
        },
      }),
    );
    if (lang && el.langtext.length && alsText(el.langtext).trim() !== el.kurztext.trim()) {
      for (const zz of langtextZeilen(el.langtext, s, LT, RECHTS - sp.text))
        lvBloecke.push({ h: zh(LT), mitNaechstem: true, zeichne: (seite, oben) => zeileZeichnen(seite, zz, sp.text, oben - LT, LT, s) });
    }
    lvBloecke.push({ h: 2.5 * MM, mitNaechstem: true, zeichne: () => undefined });
    elementeSetzen(el.kinder, tiefe + 1);
    if (o.abschnittSummen) {
      const wert = bieterId !== null ? sum.abschnitte.get(el.id)?.get(bieterId) : undefined;
      const titel = `Summe ${oz} ${el.kurztext}`.trim();
      const zz = textZeilen(titel, KT, sp.gb - 3 * MM - sp.text, true);
      lvBloecke.push({
        h: zz.length * zh(KT) + 6 * MM,
        zeichne: (seite, oben) => {
          seite.drawLine({ start: { x: sp.text, y: oben - 1.5 * MM }, end: { x: RECHTS, y: oben - 1.5 * MM }, thickness: 0.5, color: SCHWARZ });
          const g = oben - 1.5 * MM - 1.2 * MM - KT;
          zz.forEach((t, i) => zeileZeichnen(seite, t, sp.text, g - i * zh(KT), KT, s));
          const gl = g - (zz.length - 1) * zh(KT);
          if (o.preise === 'felder') feldLinie(seite, sp.gb + 2 * MM, RECHTS, gl);
          else if (wert !== undefined) rechtsbuendig(seite, zahl(wert, 2), RECHTS, gl, KT, s.fett);
        },
      });
    }
  };

  function elementeSetzen(liste: LvElement[], tiefe: number) {
    for (const el of liste) {
      if (el.art === 'abschnitt') abschnitt(el, tiefe);
      else if (el.art === 'position') position(el);
      else if (o.hinweise) hinweis(el);
    }
  }
  elementeSetzen(lv.elemente, 0);
  if (!lvBloecke.length) lvBloecke.push({ h: zh(KT), zeichne: (seite, oben) => txt(seite, 'Das LV enthält noch keine Positionen.', sp.text, oben - KT, KT, s.kursiv, GRAU) });

  // Summe am Ende des LV
  const endBloecke: Block[] = [];
  if (bs && bieter && !o.zusammenstellung) {
    endBloecke.push(ueberschriftBlock('Gesamtsumme'));
    for (const [l, v, fett] of summenZeilen(bieter.nachlass ?? 0, bs)) endBloecke.push(betragsBlock(l, v, fett));
  }
  fluss.phaseBeginnen();
  fluss.setze([...lvBloecke, ...endBloecke], 'lv');

  /* ----- Zusammenstellung ----- */
  if (o.zusammenstellung) {
    const zb: Block[] = [{ h: 10 * MM, zeichne: (seite, oben) => txt(seite, 'Zusammenstellung', LINKS, oben - 6 * MM, 13, s.fett) }];
    const rek = (liste: LvElement[], tiefe: number) => {
      for (const el of liste) {
        if (el.art !== 'abschnitt') continue;
        const wert = bieterId !== null ? sum.abschnitte.get(el.id)?.get(bieterId) : undefined;
        const einzug = Math.min(tiefe, 3) * 5 * MM;
        const zz = textZeilen(el.kurztext || '(ohne Bezeichnung)', 9.5, sp.gb - 4 * MM - sp.text - einzug, tiefe === 0);
        zb.push({
          h: zz.length * zh(9.5) + 2.4 * MM,
          zeichne: (seite, oben) => {
            const g = oben - 9.5 - 1 * MM;
            txt(seite, ozVon.get(el.id) ?? el.oz, sp.oz, g, 9.5, tiefe === 0 ? s.fett : s.normal);
            zz.forEach((t, i) => zeileZeichnen(seite, t, sp.text + einzug, g - i * zh(9.5), 9.5, s));
            const gl = g - (zz.length - 1) * zh(9.5);
            if (o.preise === 'felder') feldLinie(seite, sp.gb + 2 * MM, RECHTS, gl);
            else if (wert !== undefined) rechtsbuendig(seite, zahl(wert, 2), RECHTS, gl, 9.5, tiefe === 0 ? s.fett : s.normal);
            seite.drawLine({ start: { x: LINKS, y: oben - zz.length * zh(9.5) - 2 * MM }, end: { x: RECHTS, y: oben - zz.length * zh(9.5) - 2 * MM }, thickness: 0.3, color: LINIE });
          },
        });
        rek(el.kinder, tiefe + 1);
      }
    };
    rek(lv.elemente, 0);
    zb.push({ h: 4 * MM, zeichne: () => undefined });
    if (bs && bieter) for (const [l, v, fett] of summenZeilen(bieter.nachlass ?? 0, bs)) zb.push(betragsBlock(l, v, fett));
    else if (o.preise === 'felder') {
      for (const [l, fett, einheit] of [
        ['Summe netto', true],
        ['Nachlass ohne Bedingungen', false, '%'],
        ['Summe netto nach Nachlass', false],
        [`zzgl. ${zahl(k.mwst, k.mwst % 1 ? 1 : 0)} % Umsatzsteuer`, false],
        ['Angebotssumme brutto', true],
      ] as [string, boolean, string?][])
        zb.push(betragsBlock(l, null, fett, einheit));
      if (o.bieterangaben) zb.push(unterschriftBlock());
    }
    fluss.phaseBeginnen();
    fluss.setze(zb, 'zusammenstellung');
  }

  /* ----- Fußzeile und Seitenzahlen ----- */
  const n = fluss.seiten.length;
  const fussLinks = (d.fusszeile ?? '').trim() || d.buero.split('\n')[0]?.trim() || '';
  const fussMitte = [art.name, k.datum ? `Stand ${datumDE(k.datum)}` : ''].filter(Boolean).join(' · ');
  fluss.seiten.forEach((seite, i) => {
    seite.drawLine({ start: { x: LINKS, y: FUSS }, end: { x: RECHTS, y: FUSS }, thickness: 0.5, color: LINIE });
    const y = FUSS - 4 * MM;
    txt(seite, fussLinks, LINKS, y, 7.5, s.normal, GRAU);
    const mb = breiteVon(fussMitte, 7.5);
    txt(seite, fussMitte, LINKS + (BREITE - mb) / 2, y, 7.5, s.normal, GRAU);
    rechtsbuendig(seite, `Seite ${i + 1} von ${n}`, RECHTS, y, 7.5, s.normal, GRAU);
  });
  return doc.save();

  /* ----- Bausteine ----- */
  function ueberschriftBlock(t: string): Block {
    return {
      h: 11 * MM,
      mitNaechstem: true,
      zeichne: (seite, oben) => {
        txt(seite, t, LINKS, oben - 7 * MM, 11, s.fett);
        seite.drawLine({ start: { x: LINKS, y: oben - 9 * MM }, end: { x: RECHTS, y: oben - 9 * MM }, thickness: 0.5, color: LINIE });
      },
    };
  }

  function betragsBlock(label: string, wert: number | null, fett: boolean, einheit = waehrung): Block {
    return {
      h: 6.5 * MM,
      mitNaechstem: true,
      zeichne: (seite, oben) => {
        const g = oben - 4.8 * MM;
        const f = fett ? s.fett : s.normal;
        txt(seite, label, sp.text, g, 9.5, f);
        if (wert === null) {
          feldLinie(seite, sp.ep, RECHTS - 5 * MM, g);
          txt(seite, einheit, RECHTS - 3.5 * MM, g, 9.5, f);
        } else rechtsbuendig(seite, `${zahl(wert, 2)} ${waehrung}`, RECHTS, g, 9.5, f);
      },
    };
  }

  function summenZeilen(nachlass: number, b: NonNullable<typeof bs>): [string, number, boolean][] {
    const z: [string, number, boolean][] = [['Summe netto', b.ohneNachlass, !nachlass]];
    if (nachlass) {
      z.push([`Nachlass ${zahl(-nachlass, 2).replace(/,00$/, '')} %`, b.netto - b.ohneNachlass, false]);
      z.push(['Summe netto nach Nachlass', b.netto, true]);
    }
    z.push([`zzgl. ${zahl(k.mwst, k.mwst % 1 ? 1 : 0)} % Umsatzsteuer`, b.mwst, false]);
    z.push([bieterId === 0 ? 'Summe brutto' : 'Angebotssumme brutto', b.brutto, true]);
    return z;
  }

  function unterschriftBlock(): Block {
    return {
      h: 20 * MM,
      zeichne: (seite, oben) => {
        const g = oben - 15 * MM;
        const mitte = LINKS + BREITE * 0.42;
        seite.drawLine({ start: { x: LINKS, y: g }, end: { x: mitte - 8 * MM, y: g }, thickness: 0.5, color: SCHWARZ });
        seite.drawLine({ start: { x: mitte, y: g }, end: { x: RECHTS, y: g }, thickness: 0.5, color: SCHWARZ });
        txt(seite, 'Ort, Datum', LINKS, g - 3.8 * MM, 8, s.normal, GRAU);
        txt(seite, 'Unterschrift und Stempel des Bieters', mitte, g - 3.8 * MM, 8, s.normal, GRAU);
      },
    };
  }
}
