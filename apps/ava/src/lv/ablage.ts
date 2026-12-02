import { create } from 'zustand';
import type { LvElement } from './modell';

/**
 * Zwischenablage für LV-Elemente (Ausschneiden, Kopieren, Einfügen in der LV-Liste) – eines oder mehrere (Mehrfach-
 * auswahl), in LV-Reihenfolge. Bleibt beim Wechsel des LV erhalten, damit sich Positionen und Abschnitte auch in ein
 * anderes LV übernehmen lassen. Beim Einfügen bekommen die Elemente neue Kennungen (elementKopie), die Ablage selbst
 * bleibt unverändert und lässt sich mehrfach einfügen.
 */
export const useLvAblage = create<{ elemente: LvElement[]; setzen: (el: LvElement[]) => void }>((set) => ({
  elemente: [],
  setzen: (elemente) => set({ elemente: structuredClone(elemente) }),
}));
