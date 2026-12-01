/**
 * Zusammenhänge: zu einer Frage der Pfad durch die Normen – Paragrafen, Verwaltungsvorschriften, Normen (über frei
 * verfügbare Leitfäden bzw. Auszüge), Fachliteratur –, verbunden durch beschriftete Kanten. Gepflegt im Regelpaket
 * (`module/<modul>/zusammenhaenge.json`), dargestellt in LEXIO als Baum vom Start aus. Wo die Antwort vom Projekt
 * abhängt, verzweigt der Pfad (`zweig` mit Bedingung); der Zweig, der nach den Angaben gilt, wird hervorgehoben.
 * Konzept und Regeln: docs/baurecht.md, Abschnitt „Zusammenhänge“.
 */

import type { KurzKontext } from './kurz';
import { werten } from './kurz';
import type { KantenArt, Modul, Thema, Verbindlichkeit, Wahrheit, Zusammenhang, ZusammenhangDatei, ZusammenhangKante, ZusammenhangKnoten } from './typen';
import { KANTEN_ARTEN, THEMEN, VERBINDLICHKEITEN } from './typen';

export const ZUSAMMENHANG_FORMAT = 1;

/** Datei in einem neueren Format als dieses (von einer späteren App-Version) – wird übergangen, nicht abgelehnt */
export function zusammenhangNeuer(inhalt: unknown): boolean {
  const f = (inhalt as { format?: unknown } | null)?.format;
  return typeof f === 'number' && f > ZUSAMMENHANG_FORMAT;
}

/** Pfad der Datei im Paket */
export const ZUSAMMENHANG_PFAD = /^module\/([^/]+)\/zusammenhaenge\.json$/;

const istObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const text = (x: unknown): x is string => typeof x === 'string' && x.trim().length > 0;

const ARTEN = new Set<KantenArt>(KANTEN_ARTEN.map((k) => k.id));
const STUFEN = new Set<Verbindlichkeit>(VERBINDLICHKEITEN.map((v) => v.id));
const THEMA_IDS = new Set<Thema>(THEMEN.map((t) => t.id));

/**
 * Aufbau einer Datei prüfen (ohne Bezug auf andere Dateien): Pflichtfelder je Knotenart, Kanten zwischen vorhandenen
 * Knoten, Abzweige mit Name und Bedingung, und der Pfad ist ein Baum vom Start aus – jeder andere Knoten hat genau eine
 * eingehende Kante und ist vom Start erreichbar (damit auch ohne Kreise). Der Pfad und jeder Abzweig führen zu einem
 * Ergebnis; andere Blätter sind erlaubt (Nebenaspekte wie eine Begriffsbestimmung). Eine Fundstelle gehört zu ihrem
 * Paragrafen.
 */
export function zusammenhangAufbau(datei: unknown, pfad: string): string[] {
  const fehler: string[] = [];
  if (!istObj(datei)) return [`${pfad}: kein Objekt`];
  if (datei.format !== ZUSAMMENHANG_FORMAT) fehler.push(`${pfad}: Format ${String(datei.format)} statt ${ZUSAMMENHANG_FORMAT}`);
  const ordner = ZUSAMMENHANG_PFAD.exec(pfad)?.[1];
  if (datei.modul !== ordner) fehler.push(`${pfad}: liegt nicht im Ordner seines Moduls „${String(datei.modul)}“`);
  if (!text(datei.version)) fehler.push(`${pfad}: Version fehlt`);
  if (!istObj(datei.zusammenhaenge)) return [...fehler, `${pfad}: Zusammenhänge fehlen`];
  for (const [id, z] of Object.entries(datei.zusammenhaenge)) {
    const wo = `${pfad} ${id}`;
    if (!istObj(z) || !istObj(z.knoten) || !Array.isArray(z.kanten)) {
      fehler.push(`${wo}: Aufbau ungültig (Knoten oder Kanten fehlen)`);
      continue;
    }
    if (!text(z.frage)) fehler.push(`${wo}: Frage fehlt`);
    if (!THEMA_IDS.has(z.thema as Thema)) fehler.push(`${wo}: Thema „${String(z.thema)}“ unbekannt`);
    const knoten = z.knoten as Record<string, unknown>;
    if (typeof z.start !== 'string' || !knoten[z.start]) fehler.push(`${wo}: Start „${String(z.start)}“ ist kein Knoten`);
    for (const [kid, k] of Object.entries(knoten)) fehler.push(...knotenFehler(`${wo} Knoten ${kid}`, k));
    const eingehend = new Map<string, number>();
    for (const [i, k] of (z.kanten as unknown[]).entries()) {
      const kw = `${wo} Kante ${i + 1}`;
      if (!istObj(k)) {
        fehler.push(`${kw}: kein Objekt`);
        continue;
      }
      for (const ende of ['von', 'nach'] as const) if (typeof k[ende] !== 'string' || !knoten[k[ende] as string]) fehler.push(`${kw}: „${ende}“ ${String(k[ende])} ist kein Knoten`);
      if (!ARTEN.has(k.art as KantenArt)) fehler.push(`${kw}: Art „${String(k.art)}“ unbekannt`);
      if (k.art === 'zweig' && (!text(k.titel) || k.wenn === undefined)) fehler.push(`${kw}: ein Abzweig braucht Namen („titel“) und Bedingung („wenn“)`);
      if (k.art !== 'zweig' && k.wenn !== undefined) fehler.push(`${kw}: eine Bedingung („wenn“) gibt es nur an Abzweigen`);
      if (k.grund !== undefined && !text(k.grund)) fehler.push(`${kw}: Grund leer`);
      if (typeof k.nach === 'string') eingehend.set(k.nach, (eingehend.get(k.nach) ?? 0) + 1);
      if (istObj(knoten[k.von as string]) && (knoten[k.von as string] as { art?: unknown }).art === 'ergebnis') fehler.push(`${kw}: von einem Ergebnis geht keine Kante aus`);
    }
    // Abzweige: entweder alle Kanten eines Knotens sind Abzweige oder keine (sonst wäre unklar, was immer gilt)
    for (const kid of Object.keys(knoten)) {
      const arten = new Set((z.kanten as Partial<ZusammenhangKante>[]).filter((k) => istObj(k) && k.von === kid).map((k) => k.art === 'zweig'));
      if (arten.size > 1) fehler.push(`${wo} Knoten ${kid}: Abzweige und andere Kanten gemischt`);
    }
    // Baum vom Start aus
    for (const kid of Object.keys(knoten)) {
      const n = eingehend.get(kid) ?? 0;
      if (kid === z.start && n > 0) fehler.push(`${wo}: in den Start „${kid}“ führt eine Kante`);
      if (kid !== z.start && n !== 1) fehler.push(`${wo} Knoten ${kid}: ${n ? `${n} eingehende Kanten` : 'nicht verbunden'} – der Pfad muss ein Baum vom Start aus sein`);
    }
    if (typeof z.start === 'string' && knoten[z.start]) {
      const erreicht = new Set<string>([z.start]);
      for (let neu = true; neu; ) {
        neu = false;
        for (const k of z.kanten as Partial<ZusammenhangKante>[])
          if (istObj(k) && typeof k.von === 'string' && typeof k.nach === 'string' && erreicht.has(k.von) && !erreicht.has(k.nach)) {
            erreicht.add(k.nach);
            neu = true;
          }
      }
      for (const kid of Object.keys(knoten)) if (!erreicht.has(kid) && (eingehend.get(kid) ?? 0) === 1) fehler.push(`${wo} Knoten ${kid}: vom Start aus nicht erreichbar (Kreis?)`);
    }
    // der Pfad und jeder Abzweig führen zu einem Ergebnis – sonst bleibt die Frage dort ohne Antwort
    const kanten = (z.kanten as Partial<ZusammenhangKante>[]).filter(istObj);
    const mitErgebnis = (id: string, gesehen = new Set<string>()): boolean => {
      if (gesehen.has(id)) return false;
      gesehen.add(id);
      const k = knoten[id];
      return (istObj(k) && k.art === 'ergebnis') || kanten.some((x) => x.von === id && typeof x.nach === 'string' && mitErgebnis(x.nach, gesehen));
    };
    if (typeof z.start === 'string' && knoten[z.start] && !mitErgebnis(z.start)) fehler.push(`${wo}: der Pfad führt zu keinem Ergebnis`);
    for (const k of kanten)
      if (k.art === 'zweig' && typeof k.nach === 'string' && knoten[k.nach] && !mitErgebnis(k.nach)) fehler.push(`${wo}: der Zweig „${String(k.titel)}“ führt zu keinem Ergebnis`);
  }
  return fehler;
}

function knotenFehler(wo: string, k: unknown): string[] {
  if (!istObj(k)) return [`${wo}: kein Objekt`];
  const f: string[] = [];
  switch (k.art) {
    case 'ausgang':
    case 'ergebnis':
      if (!text(k.text)) f.push(`${wo}: Text fehlt`);
      break;
    case 'paragraf': {
      const ref = typeof k.ref === 'string' ? k.ref.split('/') : [];
      if (ref.length !== 3 || ref.some((t) => !t)) f.push(`${wo}: Verweis „${String(k.ref)}“ ist nicht „modul/norm/§“`);
      if (!text(k.fundstelle)) f.push(`${wo}: Fundstelle fehlt`);
      else if (ref.length === 3 && k.fundstelle.split('/')[0] !== ref[2]) f.push(`${wo}: Fundstelle „${k.fundstelle}“ gehört nicht zu § ${ref[2]}`);
      if (!text(k.aussage)) f.push(`${wo}: Aussage fehlt`);
      if (k.zitat !== undefined && !text(k.zitat)) f.push(`${wo}: Zitat leer`);
      if (k.stand !== undefined && (!istObj(k.stand) || Object.keys(k.stand).some((fs) => fs !== k.fundstelle))) f.push(`${wo}: Prüfsumme nur für die eigene Fundstelle`);
      break;
    }
    case 'quelle':
      if (!text(k.titel)) f.push(`${wo}: Titel fehlt`);
      if (!STUFEN.has(k.verbindlichkeit as Verbindlichkeit)) f.push(`${wo}: Verbindlichkeit „${String(k.verbindlichkeit)}“ unbekannt`);
      if (!text(k.fundstelle)) f.push(`${wo}: Fundstelle fehlt`);
      if (!text(k.aussage)) f.push(`${wo}: Aussage fehlt`);
      if (k.url !== undefined && !(typeof k.url === 'string' && /^https:\/\/[^\s]+$/.test(k.url))) f.push(`${wo}: Adresse muss mit https:// beginnen`);
      break;
    default:
      f.push(`${wo}: Art „${String(k.art)}“ unbekannt`);
  }
  return f;
}

/** ein Knoten im Baum mit der Kante, die zu ihm führt */
export interface ZusammenhangZweig {
  id: string;
  knoten: ZusammenhangKnoten;
  /** Kante vom Elternknoten (fehlt am Start) */
  kante?: ZusammenhangKante;
  /** nur bei Abzweigen: gilt dieser Zweig nach den Angaben? (ja / nein / offen) */
  gilt?: Wahrheit;
  /** fehlende Angaben, an denen der Abzweig hängt */
  offen?: string[];
  kinder: ZusammenhangZweig[];
}

/**
 * Baum vom Start aus, Kinder in der Reihenfolge der Kanten. Mit Kontext wird jeder Abzweig gegen die Angaben gewertet.
 * Eine geprüfte Datei ist ein Baum; zur Sicherheit wird kein Knoten zweimal betreten. Lässt sich ein Abzweig nicht
 * werten, gilt er als offen.
 */
export function zusammenhangBaum(z: Zusammenhang, ctx?: KurzKontext): ZusammenhangZweig {
  const besucht = new Set<string>();
  const bau = (id: string, kante?: ZusammenhangKante): ZusammenhangZweig => {
    besucht.add(id);
    const out: ZusammenhangZweig = { id, knoten: z.knoten[id], kante, kinder: [] };
    if (kante?.art === 'zweig' && ctx) {
      // eine Bedingung, die sich nicht werten lässt (etwa ein Baustein eines Moduls, das im Kontext fehlt), bleibt
      // offen – die Darstellung des Pfads darf daran nicht scheitern; Datenfehler im Paket (Zyklen, unbekannte
      // Bausteine) meldet paketPruefen
      try {
        const b = werten(kante.wenn, ctx);
        out.gilt = b.w;
        if (b.offen.length) out.offen = b.offen;
      } catch {
        out.gilt = 'offen';
      }
    }
    for (const k of z.kanten) if (k.von === id && z.knoten[k.nach] && !besucht.has(k.nach)) out.kinder.push(bau(k.nach, k));
    return out;
  };
  return bau(z.start);
}

/** Zusammenhang mit Herkunft (Modul) und Kennung */
export interface ZusammenhangEintrag {
  /** `modul/kennung` */
  id: string;
  modul: string;
  z: Zusammenhang;
}

/** Zusammenhänge der aktiven Module, nach Frage sortiert */
export function aktiveZusammenhaenge(dateien: readonly ZusammenhangDatei[], module: readonly Pick<Modul, 'id'>[]): ZusammenhangEintrag[] {
  const ids = new Set(module.map((m) => m.id));
  return dateien
    .filter((d) => ids.has(d.modul))
    .flatMap((d) => Object.entries(d.zusammenhaenge).map(([k, z]) => ({ id: `${d.modul}/${k}`, modul: d.modul, z })))
    .sort((a, b) => a.z.frage.localeCompare(b.z.frage, 'de'));
}

/** Zusammenhänge, in denen ein Paragraf (`modul/norm/§`) vorkommt */
export function zusammenhaengeMit(liste: readonly ZusammenhangEintrag[], paragraf: string): ZusammenhangEintrag[] {
  return liste.filter((e) => Object.values(e.z.knoten).some((k) => k.art === 'paragraf' && k.ref === paragraf));
}

/**
 * Verbindlichkeit eines Paragrafen nach seiner Norm: Verwaltungsvorschrift, Verordnung, sonst Gesetz (auch Satzungen
 * und Pläne sind Rechtsnormen). Aus Kurzform und Titel – genügt für die Kennzeichnung am Knoten.
 */
export function normVerbindlichkeit(def: { kurz: string; titel: string }): Verbindlichkeit {
  const s = `${def.kurz} ${def.titel}`;
  if (/verwaltungsvorschrift|\bVV\b|\bMVV\b/i.test(s)) return 'verwaltungsvorschrift';
  // Kurzformen nur in Großschreibung („BauPrüfVO“, „ArbStättV“), sonst träfe jedes Wort auf „-vo“
  if (/verordnung/i.test(s) || /(VO|[A-ZÄÖÜa-zäöüß]V)\b/.test(def.kurz)) return 'verordnung';
  return 'gesetz';
}
