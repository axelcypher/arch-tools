/**
 * Eigene Datenbank der Vorlagetexte (statt externer Textquellen): Positionen mit Kurz- und Langtext, Einheit
 * und Kostengruppe sowie Vorbemerkungen und Hinweise (Überschrift und Text), gruppiert nach Gewerk. Sie liegt für das ganze Büro im gemeinsamen Konfigurationsordner
 * (Bereich „ava-texte“) und lässt sich aus jedem LV füllen.
 */

import { konfigAendern, konfigLesen } from '@core/platform/konfig';
import type { Formattext } from '../format/rtf';
import { alsText } from '../format/rtf';
import type { Hinweis, Lv, Position } from './modell';
import { durchlaufen, neueId } from './modell';
import { schreibend } from '../schreiben';

/** Art der Vorlage; fehlt sie (ältere Einträge), ist es eine Position */
export type VorlagenArt = 'position' | 'vorbemerkung' | 'hinweis';

export const VORLAGEN_ART_NAME: Record<VorlagenArt, string> = { position: 'Position', vorbemerkung: 'Vorbemerkung', hinweis: 'Hinweis' };

export const VORLAGEN_ART_MEHRZAHL: Record<VorlagenArt, string> = { position: 'Positionen', vorbemerkung: 'Vorbemerkungen', hinweis: 'Hinweise' };

export const vorlagenArt = (v: Pick<Vorlagetext, 'art'>): VorlagenArt => v.art ?? 'position';

export interface Vorlagetext {
  id: string;
  /** fehlt bei Positionen (so bleiben ältere Einträge gültig) */
  art?: Exclude<VorlagenArt, 'position'>;
  /** Gruppe, z. B. „Fliesenarbeiten“ */
  gruppe: string;
  kurztext: string;
  langtext: Formattext;
  einheit?: string;
  kostengruppe?: string;
  /** Richtpreis (Einheitspreis netto) als Vorgabe für den Kostenansatz */
  richtpreis?: number;
  geaendert: string;
}

const BEREICH = 'ava-texte';

export async function vorlagenLaden(): Promise<Vorlagetext[]> {
  const roh = await konfigLesen(BEREICH);
  if (!Array.isArray(roh)) return [];
  // fehlerhafte Einträge im gemeinsamen Ordner nicht durchreichen: Pflichtfelder absichern
  return (roh as Partial<Vorlagetext>[])
    .filter((v): v is Partial<Vorlagetext> & { kurztext: string } => !!v && typeof v === 'object' && typeof v.kurztext === 'string')
    .map(
      (v) =>
        ({
          ...v,
          id: typeof v.id === 'string' && v.id ? v.id : neueId('t'),
          art: v.art === 'vorbemerkung' || v.art === 'hinweis' ? v.art : undefined,
          gruppe: typeof v.gruppe === 'string' ? v.gruppe : '',
          langtext: Array.isArray(v.langtext) ? v.langtext : [],
          geaendert: typeof v.geaendert === 'string' ? v.geaendert : '',
        }) as Vorlagetext,
    );
}

export function vorlagenAendern(f: (v: Vorlagetext[]) => Vorlagetext[]): Promise<Vorlagetext[]> {
  return schreibend(konfigAendern(BEREICH, (roh) => f(Array.isArray(roh) ? (roh as Vorlagetext[]) : [])));
}

export function vorlageAusPosition(p: Position, gruppe: string): Vorlagetext {
  const ep = p.preise['0']?.ep;
  return {
    id: neueId('t'),
    gruppe,
    kurztext: p.kurztext,
    langtext: p.langtext,
    ...(p.einheit ? { einheit: p.einheit } : {}),
    ...(p.kostengruppe ? { kostengruppe: p.kostengruppe } : {}),
    ...(ep != null ? { richtpreis: ep } : {}),
    geaendert: new Date().toISOString(),
  };
}

/** Vorbemerkung bzw. Hinweis als Vorlage (Überschrift und Text) */
export function vorlageAusHinweis(h: Hinweis, gruppe: string): Vorlagetext {
  return { id: neueId('t'), art: h.vorbemerkung ? 'vorbemerkung' : 'hinweis', gruppe, kurztext: h.kurztext, langtext: h.langtext, geaendert: new Date().toISOString() };
}

const schluessel = (art: VorlagenArt, kurztext: string, langtext: Formattext) => `${art}\u0000${kurztext}\u0000${alsText(langtext)}`;

/** alle Positionen, Vorbemerkungen und Hinweise eines LV als Vorlagen (gleiche Texte derselben Art nicht doppelt) */
export function vorlagenAusLv(lv: Lv, gruppe: string, vorhanden: Vorlagetext[]): Vorlagetext[] {
  const schon = new Set(vorhanden.map((v) => schluessel(vorlagenArt(v), v.kurztext, v.langtext)));
  const neu: Vorlagetext[] = [];
  for (const { el } of durchlaufen(lv.elemente)) {
    if (el.art === 'abschnitt') continue;
    const v = el.art === 'position' ? vorlageAusPosition(el, gruppe) : vorlageAusHinweis(el, gruppe);
    const k = schluessel(vorlagenArt(v), v.kurztext, v.langtext);
    // Hinweise ohne Text (nur die vorgegebene Überschrift) sind keine Vorlage wert
    if (schon.has(k) || !v.kurztext.trim() || (el.art === 'hinweis' && !alsText(el.langtext).trim())) continue;
    schon.add(k);
    neu.push(v);
  }
  return neu;
}

/** Vorschlag für die Gruppe neuer Vorlagen: die Bezeichnung des LV ohne Gewerknummer („G08 Rohbau“ → „Rohbau“) */
export const gruppeVorschlag = (lv: Lv) => lv.kopf.bezeichnung.replace(/^G\s*\d+\s*/i, '').trim() || 'Allgemein';

/** Gruppe umbenennen (alle Vorlagen der Gruppe; eine schon vorhandene Gruppe gleichen Namens wird so zusammengeführt) */
export function gruppeUmbenennen(liste: Vorlagetext[], alt: string, neu: string): Vorlagetext[] {
  const name = neu.trim();
  if (!name || name === alt) return liste;
  const jetzt = new Date().toISOString();
  return liste.map((v) => (v.gruppe === alt ? { ...v, gruppe: name, geaendert: jetzt } : v));
}

/** einer Vorlage eine andere Gruppe geben */
export function gruppeSetzen(liste: Vorlagetext[], id: string, gruppe: string): Vorlagetext[] {
  const name = gruppe.trim();
  if (!name) return liste;
  return liste.map((v) => (v.id === id && v.gruppe !== name ? { ...v, gruppe: name, geaendert: new Date().toISOString() } : v));
}

/** Suche in Kurztext, Langtext, Gruppe und Kostengruppe (alle Wörter müssen vorkommen) */
export function vorlagenSuchen(liste: Vorlagetext[], suche: string, gruppe?: string, arten?: readonly VorlagenArt[]): Vorlagetext[] {
  const woerter = suche.toLowerCase().split(/\s+/).filter(Boolean);
  return liste.filter((v) => {
    if (gruppe && v.gruppe !== gruppe) return false;
    if (arten && !arten.includes(vorlagenArt(v))) return false;
    if (!woerter.length) return true;
    const t = `${v.gruppe} ${v.kurztext} ${alsText(v.langtext)} ${v.kostengruppe ?? ''} ${v.einheit ?? ''}`.toLowerCase();
    return woerter.every((w) => t.includes(w));
  });
}
