import type { Abschnitt, LvElement } from './modell';
import { durchlaufen, entferneElement, finde, fuegeEin } from './modell';

/**
 * Mehrfachauswahl und Verschieben per Ziehen in der LV-Liste. Wirken nur auf die „Wurzeln“ der Auswahl: Ist ein
 * Abschnitt gewählt, gehört sein Inhalt schon dazu.
 */

/** gewählte Elemente ohne die, deren Abschnitt ebenfalls gewählt ist – in Lesereihenfolge */
export function wurzeln(elemente: LvElement[], ids: Iterable<string>): LvElement[] {
  const gewaehlt = new Set(ids);
  const out: LvElement[] = [];
  for (const { el, pfad } of durchlaufen(elemente)) if (gewaehlt.has(el.id) && !pfad.some((a) => gewaehlt.has(a.id))) out.push(el);
  return out;
}

/** Abschnittsebenen in einem Element (Abschnitt ohne Unterabschnitte = 1, Position/Hinweis = 0) */
export function ebenen(el: LvElement): number {
  return el.art === 'abschnitt' ? 1 + Math.max(0, ...el.kinder.map(ebenen)) : 0;
}

/** GAEB trennt Ebenen mit Abschnitten von Ebenen mit Positionen: hinter einem Abschnitt darf keine Position stehen */
function gemischt(liste: LvElement[]): boolean {
  const erster = liste.findIndex((e) => e.art === 'abschnitt');
  return erster >= 0 && liste.slice(erster + 1).some((e) => e.art === 'position');
}

export type Ablage = 'vor' | 'nach' | 'in';

/**
 * Elemente `ids` (Wurzeln der Auswahl) vor, hinter oder – bei einem Abschnitt – in das Ziel verschieben. Ergebnis:
 * neue Elementliste, oder null, wenn das nicht geht: Ziel in der Auswahl selbst, Position hinter einem Abschnitt
 * derselben Ebene, mehr Abschnittsebenen als die OZ-Maske hat (`abschnittsEbenen`).
 */
export function verschiebe(elemente: LvElement[], ids: string[], zielId: string, wo: Ablage, abschnittsEbenen: number): LvElement[] | null {
  const bewegt = wurzeln(elemente, ids);
  if (!bewegt.length) return null;
  // nicht in sich selbst oder den eigenen Inhalt
  const zielFund = finde(elemente, zielId);
  if (!zielFund) return null;
  if (bewegt.some((b) => b.id === zielId || zielFund.pfad.some((a) => a.id === b.id))) return null;
  if (wo === 'in' && zielFund.el.art !== 'abschnitt') return null;

  let rest = elemente;
  for (const b of bewegt) rest = entferneElement(rest, b.id);
  const ziel = finde(rest, zielId)!;
  const inId = wo === 'in' ? zielId : (ziel.pfad[ziel.pfad.length - 1]?.id ?? null);
  const tiefe = wo === 'in' ? ziel.pfad.length + 1 : ziel.pfad.length;
  if (bewegt.some((b) => tiefe + ebenen(b) > abschnittsEbenen)) return null;
  let index = wo === 'in' ? (ziel.el as Abschnitt).kinder.length : ziel.index + (wo === 'nach' ? 1 : 0);
  for (const b of bewegt) rest = fuegeEin(rest, b, inId, index++);
  const liste = inId === null ? rest : (finde(rest, inId)!.el as Abschnitt).kinder;
  if (gemischt(liste)) return null;
  // unverändert (an dieselbe Stelle gezogen)?
  return JSON.stringify(rest) === JSON.stringify(elemente) ? null : rest;
}
