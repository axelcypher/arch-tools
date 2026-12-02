import { create } from 'zustand';
import type { LvElement } from './modell';

/**
 * Zwischenablage für LV-Elemente (Ausschneiden, Kopieren, Einfügen in der LV-Liste). Bleibt beim Wechsel des LV
 * erhalten, damit sich Positionen und Abschnitte auch in ein anderes LV übernehmen lassen. Beim Einfügen bekommt das
 * Element neue Kennungen (elementKopie), die Ablage selbst bleibt unverändert und lässt sich mehrfach einfügen.
 */
export const useLvAblage = create<{ element: LvElement | null; setzen: (el: LvElement) => void }>((set) => ({
  element: null,
  setzen: (element) => set({ element: structuredClone(element) }),
}));
