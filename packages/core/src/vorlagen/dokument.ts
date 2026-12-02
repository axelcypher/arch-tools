import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { ExportContext, Row, Value } from '../excel/context';
import { resolveText } from '../excel/context';
import { projektWerte } from '../excel/projekt';
import { LEISTUNGSPHASEN, type Project } from '../model';
import { datumNachFormat, ersetzen, type Wert } from '../platzhalter';
import { sichererDateiname } from '../projektdatei';
import { ATLAS_VORLAGE } from '../einstellungen/variablen';

/**
 * Dokumente aus Vorlagen – gemeinsam für ATLAS (Vorlagen beim Anlegen eines Projekts) und PERMIO („Neues Dokument aus
 * Vorlage“). Platzhalter stehen in doppelten geschweiften Klammern ({{projekt.nummer}}, {{bauherr.name}} …) – wie in
 * den Excel-Vorlagen von QUADRIO, TERRIO und NUMIO. Unbekannte Platzhalter bleiben stehen, damit Tippfehler auffallen.
 *
 *   Textdateien (.md, .txt, .csv, .json, .html, .xml …)  Platzhalter im Text
 *   Excel (.xlsx, aus .xltx)                             Vorlagen-Engine mit Wiederholungszeilen
 *   Word (.docx, .docm, aus .dotx/.dotm)                 Platzhalter im Text, in Kopf- und Fußzeilen
 *   alles andere                                         unverändert kopiert
 *
 * Office-Vorlagen (.dotx, .xltx, .potx …) werden im Projekt zu Dokumenten (.docx, .xlsx, .pptx …).
 */

/* ---------- Endungen ---------- */

/** Office-Vorlage → Dokument: Endung im Projekt */
export const DOKUMENT_AUS_VORLAGE: Record<string, string> = { '.dotx': '.docx', '.dotm': '.docm', '.xltx': '.xlsx', '.xltm': '.xlsm', '.potx': '.pptx', '.potm': '.pptm' };

/** Endung samt Punkt („.xlsx“), leer ohne Endung */
export function endungVon(name: string): string {
  const punkt = name.lastIndexOf('.');
  return punkt > 0 ? name.slice(punkt) : '';
}

/** Endung des Dokuments, das aus einer Datei dieses Namens entsteht (Office-Vorlagen werden zu Dokumenten) */
export const dokumentEndung = (name: string): string => {
  const alt = endungVon(name);
  return DOKUMENT_AUS_VORLAGE[alt.toLowerCase()] ?? alt;
};

/** Inhaltstypen der Office-Vorlagen und der zugehörigen Dokumente */
const INHALTSTYP: [string, string][] = [
  ['wordprocessingml.template.main+xml', 'wordprocessingml.document.main+xml'],
  ['ms-word.template.macroEnabledTemplate.main+xml', 'ms-word.document.macroEnabled.main+xml'],
  ['spreadsheetml.template.main+xml', 'spreadsheetml.sheet.main+xml'],
  ['ms-excel.template.macroEnabled.main+xml', 'ms-excel.sheet.macroEnabled.main+xml'],
  ['presentationml.template.main+xml', 'presentationml.presentation.main+xml'],
  ['ms-powerpoint.template.macroEnabled.main+xml', 'ms-powerpoint.presentation.macroEnabled.main+xml'],
];

/**
 * Office-Vorlage (.dotx, .xltx, .potx …) als Dokument: Nur der Inhaltstyp des Hauptteils unterscheidet sie –
 * ohne die Änderung verweigert Office das Öffnen einer umbenannten Vorlage. Andere Dateien bleiben unverändert.
 */
export function alsDokument(name: string, daten: Uint8Array): Uint8Array {
  if (!DOKUMENT_AUS_VORLAGE[endungVon(name).toLowerCase()]) return daten;
  let zip: ReturnType<typeof unzipSync>;
  try {
    zip = unzipSync(daten);
  } catch (e) {
    throw new Error(`Die Office-Vorlage ist beschädigt: ${e instanceof Error ? e.message : String(e)}`);
  }
  const ct = zip['[Content_Types].xml'];
  if (!ct) return daten;
  const xml = strFromU8(ct);
  let neu = xml;
  for (const [vorlage, dokument] of INHALTSTYP) neu = neu.split(vorlage).join(dokument);
  if (neu === xml) return daten;
  zip['[Content_Types].xml'] = strToU8(neu);
  return zipSync(zip, { level: 6 });
}

/* ---------- Inhalte ---------- */

const TEXT = /\.(md|txt|csv|tsv|json|html?|xml|ya?ml|ini|url)$/i;

const xmlEscape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function text(v: unknown): string {
  return typeof v === 'number' ? v.toLocaleString('de-DE', { maximumFractionDigits: 2 }) : String(v);
}

/** Platzhalter in einem Text ersetzen */
export function fuelleText(inhalt: string, ctx: ExportContext): string {
  return inhalt.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (m) => {
    const v = resolveText(m, ctx);
    return v === m ? m : text(v);
  });
}

/** Teile eines Word-Dokuments mit Text: Fließtext, Kopf- und Fußzeilen, Fuß- und Endnoten */
const WORD_TEXT = /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/;

/**
 * Word: Platzhalter im Fließtext, in Kopf- und Fußzeilen. Ein Platzhalter muss in Word in einem Zug getippt
 * sein – wechselt mittendrin die Formatierung, zerlegt Word ihn, und er wird nicht erkannt.
 */
export function fuelleDocx(daten: Uint8Array, ctx: ExportContext): Uint8Array {
  const zip = unzipSync(daten);
  let geaendert = false;
  for (const name of Object.keys(zip)) {
    if (!WORD_TEXT.test(name)) continue;
    const xml = strFromU8(zip[name]);
    const neu = xml.replace(/\{\{\s*([^{}<>]+?)\s*\}\}/g, (m) => {
      const v = resolveText(m, ctx);
      // Zeilenumbrüche als Umbruch im Absatz
      return v === m ? m : xmlEscape(text(v)).replace(/\r?\n/g, '</w:t><w:br/><w:t xml:space="preserve">');
    });
    if (neu !== xml) {
      zip[name] = strToU8(neu);
      geaendert = true;
    }
  }
  return geaendert ? zipSync(zip, { level: 6 }) : daten;
}

/** Füllt eine Vorlage je nach Dateiart (nach dem Namen im Projekt); unbekannte Arten bleiben unverändert */
export async function fuelleVorlage(name: string, daten: Uint8Array, ctx: ExportContext): Promise<Uint8Array> {
  if (TEXT.test(name)) {
    // BOM erhalten (Excel-CSV)
    const bom = daten.length >= 3 && daten[0] === 0xef && daten[1] === 0xbb && daten[2] === 0xbf;
    const inhalt = new TextDecoder('utf-8').decode(bom ? daten.subarray(3) : daten);
    const neu = strToU8(fuelleText(inhalt, ctx));
    if (!bom) return neu;
    const out = new Uint8Array(neu.length + 3);
    out.set([0xef, 0xbb, 0xbf]);
    out.set(neu, 3);
    return out;
  }
  if (/\.xlsx$/i.test(name)) return (await import('../excel/fill')).fuelleVorlage(daten, ctx);
  if (/\.doc[xm]$/i.test(name)) return fuelleDocx(daten, ctx);
  return daten;
}

/** Teile eines Office-Dokuments, in denen nach dem Füllen noch Platzhalter stehen können */
const OFFICE_TEXT = /^(word\/(document|header\d*|footer\d*|footnotes|endnotes)|xl\/(sharedStrings|worksheets\/sheet\d+))\.xml$/;

/**
 * Platzhalter, die nach dem Füllen noch im Word- bzw. Excel-Dokument stehen (unbekannt oder ohne Wert) – für den
 * Hinweis nach dem Anlegen. Jeder einmal, in der Reihenfolge des Vorkommens; ein beschädigtes Dokument ergibt keine.
 */
export function offenePlatzhalter(daten: Uint8Array): string[] {
  let zip: ReturnType<typeof unzipSync>;
  try {
    zip = unzipSync(daten, { filter: (f) => OFFICE_TEXT.test(f.name) });
  } catch {
    return [];
  }
  const gefunden = new Set<string>();
  for (const name of Object.keys(zip).sort()) for (const m of strFromU8(zip[name]).matchAll(/\{\{\s*([^{}<>]+?)\s*\}\}/g)) gefunden.add(`{{${m[1]}}}`);
  return [...gefunden];
}

/* ---------- Projektdaten als Platzhalter ---------- */

/**
 * Werte für Platzhalter in Vorlagen aus der Projektdatei. Die Projektangaben heißen wie in den Excel-Vorlagen der
 * anderen Werkzeuge ({{projekt.name}}, {{bauherr.name}} …), dazu Projektnummer, Kurzname, Bezeichnung, Aktenzeichen,
 * Name des Projektordners, Leistungsphasen und Beteiligte (als Text bzw. in Excel je Zeile).
 */
export function projektKontext(p: Project, o: { ordner?: string; date?: Date } = {}): ExportContext {
  const date = o.date ?? new Date();
  const m = p.meta;
  const beteiligte = m.beteiligte ?? [];
  const leistungsphasen = m.leistungsphasen ?? [];
  const scalars: Record<string, Value> = {
    ...projektWerte(p, date),
    'projekt.nummer': m.projektcode,
    'projekt.kurzname': m.kurzname ?? '',
    'projekt.bezeichnung': m.vorhaben ?? '',
    'projekt.aktenzeichen': m.aktenzeichen ?? '',
    'projekt.ordner': o.ordner ?? '',
    'projekt.leistungsphasen': leistungsphasen.join(', '),
    'datum.iso': datumNachFormat(date, 'JJJJ-MM-TT'),
    jahr: date.getFullYear(),
    beteiligte: beteiligte.map((b) => [b.rolle && `${b.rolle}:`, b.name, b.kontakt && `(${b.kontakt})`].filter(Boolean).join(' ')).join('\n'),
    // kurze Namen für Datei- und Ordnernamen
    nummer: m.projektcode,
    kurzname: m.kurzname ?? '',
  };
  const beteiligter: Row[] = beteiligte.map((b, i) => ({ nr: i + 1, rolle: b.rolle, name: b.name, kontakt: b.kontakt }));
  const lph: Row[] = LEISTUNGSPHASEN.filter((l) => leistungsphasen.includes(l.nr)).map((l) => ({ nr: l.nr, name: l.label }));
  return { scalars, collections: { beteiligter, lph } };
}

/* ---------- Vorlagen auswählen und benennen ---------- */

export type DokumentArt = 'word' | 'excel';

/** Word- und Excel-Vorlagen, aus denen ein Dokument mit eingesetzten Projektdaten entsteht */
// ohne Makros: .docm/.xlsm legen die Apps nicht als neue Dokumente an (Endungen der Hülle: pdf, xlsx, xlsm, docx, oap)
const DOKUMENT_ARTEN: Record<string, DokumentArt> = { '.docx': 'word', '.dotx': 'word', '.xlsx': 'excel', '.xltx': 'excel' };

/** Art des Dokuments aus einer Vorlage; `null` für Dateien, die nicht gefüllt werden (PDF, .xlsm, Bilder …) */
export const dokumentArt = (name: string): DokumentArt | null => DOKUMENT_ARTEN[endungVon(name).toLowerCase()] ?? null;

export interface DokumentVorlage {
  /** Pfad im Vorlagenordner mit „/“ */
  pfad: string;
  /** Dateiname mit Endung */
  datei: string;
  /** Unterordner im Vorlagenordner („“ = oberste Ebene) */
  ordner: string;
  art: DokumentArt;
  /** Vorschlag für den Namen des Dokuments: Name der Vorlage ohne Endung und ohne Platzhalter */
  name: string;
  geaendert: number;
}

/** Vorschlag für den Dokumentnamen: „{PROJEKT_KUERZEL} Erläuterung.dotx“ → „Erläuterung“ */
export function vorlagenName(datei: string): string {
  const endung = endungVon(datei);
  const basis = endung ? datei.slice(0, -endung.length) : datei;
  const ohne = basis
    .replace(/\{[^{}]*\}/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s_\-]+|[\s_\-]+$/g, '');
  return ohne || basis;
}

/**
 * Word- und Excel-Vorlagen aus der Liste des Vorlagenordners (alle Ebenen), nach Ordner und Name sortiert. Sperrdateien
 * von Office (`~$…`), versteckte Dateien und Ordner (Punkt am Anfang) und andere Dateiarten zählen nicht.
 */
export function dokumentVorlagen(eintraege: { pfad: string; ordner: boolean; geaendert?: number }[]): DokumentVorlage[] {
  const out: DokumentVorlage[] = [];
  for (const e of eintraege) {
    if (e.ordner) continue;
    const pfad = e.pfad.replace(/\\/g, '/');
    const teile = pfad.split('/');
    const datei = teile.pop() ?? pfad;
    if (datei.startsWith('~$') || teile.some((t) => t.startsWith('.')) || datei.startsWith('.')) continue;
    const art = dokumentArt(datei);
    if (!art) continue;
    out.push({ pfad, datei, ordner: teile.join('/'), art, name: vorlagenName(datei), geaendert: e.geaendert ?? 0 });
  }
  const vgl = (a: string, b: string) => a.localeCompare(b, 'de', { numeric: true, sensitivity: 'base' });
  return out.sort((a, b) => vgl(a.ordner, b.ordner) || vgl(a.datei, b.datei));
}

/** Enthält das Schema den Namen ({Name}, alt {name})? */
const MIT_NAME = /\{name\}/i;

/**
 * Dateiname eines neuen Dokuments: das Dateinamenschema für Vorlagen (Einstellungen › Pfade und Benennung, Vorgabe
 * `{PROJEKT_KUERZEL} {Name}`) mit dem eingegebenen Namen als {Name}; die Endung kommt von der Vorlage (Office-Vorlagen
 * werden zu Dokumenten). Beginnt der eingegebene Name schon mit dem Projektkürzel, steht es nicht doppelt da
 * („BS9 Erläuterung“ → „BS9 Erläuterung.docx“). Ohne {Name} im Schema wird der Name angehängt. Leer ohne Namen.
 */
export function dokumentDateiname(vorlage: string, eingabe: string, schema: string, werte: Record<string, Wert>): string {
  let name = sichererDateiname(eingabe);
  if (!name) return '';
  const muster = schema.trim() ? (MIT_NAME.test(schema) ? schema.trim() : `${schema.trim()} {Name}`) : '{Name}';
  const kuerzel = typeof werte.PROJEKT_KUERZEL === 'string' ? werte.PROJEKT_KUERZEL.trim() : '';
  if (kuerzel && /\{(PROJEKT_KUERZEL|projekt|kürzel|kuerzel|nummer|projektcode)\}/i.test(muster)) {
    const vorn = new RegExp(`^${kuerzel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:[\\s_\\-]+|$)`, 'i');
    const rest = name.replace(vorn, '');
    if (rest !== name) name = rest;
  }
  const endung = dokumentEndung(vorlage);
  let out = sichererDateiname(ersetzen(muster, ATLAS_VORLAGE, { ...werte, Name: name }, { saeubern: (t) => sichererDateiname(t) }));
  if (!out) out = name || kuerzel;
  if (endung && out.toLowerCase().endsWith(endung.toLowerCase())) out = out.slice(0, -endung.length);
  return `${out}${endung}`;
}

/** Der erste freie Name im Ordner: „Name.docx“, sonst „Name (2).docx“, „Name (3).docx“ … */
export function freierDokumentname(vorhanden: Iterable<string>, name: string): string {
  const belegt = new Set([...vorhanden].map((n) => n.toLowerCase()));
  if (!belegt.has(name.toLowerCase())) return name;
  const endung = endungVon(name);
  const stamm = endung ? name.slice(0, -endung.length) : name;
  for (let i = 2; ; i++) {
    const n = `${stamm} (${i})${endung}`;
    if (!belegt.has(n.toLowerCase())) return n;
  }
}
