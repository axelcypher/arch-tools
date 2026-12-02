/**
 * Zwischenspeicher nach Absturz: Solange ein LV ungespeicherte Änderungen hat, liegt sein Stand wenige Sekunden nach
 * der letzten Änderung im Speicher des Programms auf diesem Rechner (IndexedDB – nicht in der Konfiguration, nicht im
 * gemeinsamen Ordner, nicht im Projekt). Beim nächsten Öffnen derselben Datei bietet FABRIO an, ihn
 * wiederherzustellen. Gespeichert oder verworfen, wird der Zwischenstand gelöscht.
 *
 * Alle Zugriffe laufen nacheinander (eine Kette): ein gerade angestoßenes Löschen kommt vor einem späteren Lesen.
 * Ohne IndexedDB (Tests) hält eine Map im Speicher die Stände.
 */

import { logger } from '@core/platform/log';
import type { DateiStand } from './dateien';
import type { Lv } from './lv/modell';

const log = logger('zwischenspeicher');

export interface Zwischenstand {
  /** Projektordner und Pfad der LV-Datei */
  ordner: string;
  pfad: string;
  /** Zeitpunkt des Zwischenstands (ISO) */
  zeit: string;
  /** Stand der Datei beim Öffnen – weicht er beim Wiederherstellen ab, wurde die Datei seitdem anders gespeichert */
  dateiStand: DateiStand;
  lv: Lv;
}

/** Schlüssel je LV-Datei (Groß-/Kleinschreibung wie unter Windows egal) */
export const schluessel = (ordner: string, pfad: string) => `${ordner.toLowerCase()}|${pfad.toLowerCase()}`;

interface Ablage {
  lesen(k: string): Promise<unknown>;
  schreiben(k: string, wert: unknown): Promise<void>;
  loeschen(k: string): Promise<void>;
}

const DB = 'arch-tools-fabrio';
const STORE = 'zwischenstand';

function indexedDbAblage(): Ablage {
  let db: Promise<IDBDatabase> | null = null;
  const verbindung = () =>
    (db ??= new Promise((resolve, reject) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    }));
  const anfrage = <T>(modus: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>) =>
    verbindung().then(
      (d) =>
        new Promise<T>((resolve, reject) => {
          const t = d.transaction(STORE, modus);
          const r = f(t.objectStore(STORE));
          t.oncomplete = () => resolve(r.result);
          t.onerror = () => reject(t.error);
          t.onabort = () => reject(t.error);
        }),
    );
  return {
    lesen: (k) => anfrage('readonly', (s) => s.get(k)),
    schreiben: (k, w) => anfrage('readwrite', (s) => s.put(w, k)).then(() => undefined),
    loeschen: (k) => anfrage('readwrite', (s) => s.delete(k)).then(() => undefined),
  };
}

function speicherAblage(): Ablage {
  const m = new Map<string, unknown>();
  return {
    lesen: async (k) => (m.has(k) ? structuredClone(m.get(k)) : undefined),
    schreiben: async (k, w) => void m.set(k, structuredClone(w)),
    loeschen: async (k) => void m.delete(k),
  };
}

let ablage: Ablage = typeof indexedDB === 'undefined' ? speicherAblage() : indexedDbAblage();
/** nur für Tests: frische Ablage im Speicher */
export const zwischenspeicherZuruecksetzen = () => void (ablage = speicherAblage());

let kette: Promise<unknown> = Promise.resolve();
function nacheinander<T>(f: () => Promise<T>): Promise<T> {
  const p = kette.then(f, f);
  kette = p.catch(() => undefined);
  return p;
}

const istZwischenstand = (x: unknown): x is Zwischenstand => {
  const z = x as Zwischenstand;
  return !!z && typeof z === 'object' && typeof z.ordner === 'string' && typeof z.pfad === 'string' && typeof z.zeit === 'string' && !!z.lv && Array.isArray(z.lv.elemente) && !!z.dateiStand;
};

export function zwischenstandLesen(ordner: string, pfad: string): Promise<Zwischenstand | null> {
  return nacheinander(async () => {
    try {
      const roh = await ablage.lesen(schluessel(ordner, pfad));
      return istZwischenstand(roh) ? roh : null;
    } catch (e) {
      log.warn('Zwischenstand nicht lesbar', e);
      return null;
    }
  });
}

/** schreiben; gelingt das nicht (z. B. Speicher voll), wird ein älterer Stand gelöscht, statt später veraltet angeboten zu werden */
export function zwischenstandSchreiben(z: Zwischenstand): Promise<boolean> {
  return nacheinander(async () => {
    const k = schluessel(z.ordner, z.pfad);
    try {
      await ablage.schreiben(k, z);
      return true;
    } catch (e) {
      log.warn('Zwischenstand nicht geschrieben', e);
      await ablage.loeschen(k).catch(() => undefined);
      return false;
    }
  });
}

export function zwischenstandLoeschen(ordner: string, pfad: string): Promise<void> {
  return nacheinander(async () => {
    try {
      await ablage.loeschen(schluessel(ordner, pfad));
    } catch (e) {
      log.warn('Zwischenstand nicht gelöscht', e);
    }
  });
}

/** Wartezeit nach der letzten Änderung, bis der Zwischenstand geschrieben wird */
export const ZWISCHENSPEICHER_MS = 3000;
