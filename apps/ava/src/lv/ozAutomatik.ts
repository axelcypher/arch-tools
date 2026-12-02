import { create } from 'zustand';
import type { Lv } from './modell';
import { istFortlaufend, neuNummerieren, ozFestGrund } from './modell';

/**
 * „OZ automatisch nachführen“: Ist ein LV fortlaufend nummeriert, bleibt es das – nach Hinzufügen, Einfügen,
 * Duplizieren, Verschieben, Ein-/Ausrücken und Entfernen werden die OZ nach der OZ-Maske neu vergeben. Nicht, sobald
 * Bieter eingetragen, Angebote, ein Auftrag oder Nachträge da sind (ozFestGrund), und nicht bei einem LV, das schon vorher anders
 * nummeriert war (z. B. aus GAEB übernommen oder OZ von Hand gesetzt) – dessen Nummern bleiben, wie sie sind.
 * Persönliche Einstellung je Arbeitsplatz, Vorgabe: an.
 */

const SCHLUESSEL = 'ava:ozAutomatisch';

const lesen = () => {
  try {
    return localStorage.getItem(SCHLUESSEL) !== 'aus';
  } catch {
    return true;
  }
};

export const useOzAutomatik = create<{ an: boolean; setzen: (an: boolean) => void }>((set) => ({
  an: lesen(),
  setzen: (an) => {
    try {
      localStorage.setItem(SCHLUESSEL, an ? 'an' : 'aus');
    } catch {
      /* ohne Speicher gilt die Wahl bis zum Schließen */
    }
    set({ an });
  },
}));

/** Gliederung ändern und dabei – wenn eingeschaltet und zulässig – die OZ nachführen */
export function mitOzNachfuehren(vorher: Lv, nachher: Lv, an = useOzAutomatik.getState().an): Lv {
  if (!an || nachher === vorher || ozFestGrund(vorher) || !istFortlaufend(vorher.elemente, vorher.ozMaske)) return nachher;
  return { ...nachher, elemente: neuNummerieren(nachher.elemente, nachher.ozMaske) };
}
