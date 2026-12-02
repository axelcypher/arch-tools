import type { Lv } from './modell';
import { durchlaufen } from './modell';

/** Befund von „LV prüfen“: ein Element mit allem, was ihm fehlt */
export interface Befund {
  id: string;
  kurztext: string;
  /** was fehlt, z. B. „ohne Menge“ */
  maengel: string[];
  /** fehlt etwas, ohne das Bieter nicht sinnvoll anbieten können (Menge, Einheit, Kurztext) */
  wichtig: boolean;
}

const leer = (s: string | undefined) => !s || !s.trim();

/**
 * Vollständigkeit des LV vor dem Versand: Positionen ohne Kurztext, Menge, Einheit (wichtig) bzw. ohne Langtext,
 * Kostengruppe oder Preis im Kostenansatz, leere Abschnitte. Die OZ prüft FABRIO schon in der Tabelle (doppelt, nicht
 * aufsteigend).
 */
export function lvPruefen(lv: Lv): Befund[] {
  const out: Befund[] = [];
  for (const { el } of durchlaufen(lv.elemente)) {
    const wichtig: string[] = [];
    const sonst: string[] = [];
    if (el.art === 'position') {
      if (leer(el.kurztext) || el.kurztext === 'Neue Position') wichtig.push('ohne Kurztext');
      if (el.menge === null || el.menge === 0) wichtig.push('ohne Menge');
      if (leer(el.einheit)) wichtig.push('ohne Einheit');
      if (!el.langtext.some((a) => a.laeufe.some((l) => l.text.trim()))) sonst.push('ohne Langtext');
      if (leer(el.kostengruppe)) sonst.push('ohne Kostengruppe');
      if (el.preise['0']?.ep == null) sonst.push('ohne Preis im Kostenansatz');
    } else if (el.art === 'abschnitt') {
      if (!el.kinder.length) sonst.push('Abschnitt leer');
      if (leer(el.kurztext) || el.kurztext === 'Neuer Abschnitt') sonst.push('ohne Bezeichnung');
    }
    const maengel = [...wichtig, ...sonst];
    if (maengel.length) out.push({ id: el.id, kurztext: el.kurztext, maengel, wichtig: wichtig.length > 0 });
  }
  return out;
}
