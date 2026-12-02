/**
 * Bewusst ausgenommene Angaben des offenen Formulars im aktiven Antrag (ausnahmen.ts) – lesen und setzen über den
 * Antrag (Projektdatei).
 */
import { useMemo } from 'react';
import type { Ausnahme } from './ausnahmen';
import { ausnahmenFuer } from './ausnahmen';
import { formularSchluessel } from './antrag';
import { useAntrag } from './antragStore';
import type { OffenesFormular } from './store';

const LEER: Record<string, Ausnahme> = {};

/**
 * Die bewusst ausgenommenen Angaben des offenen Formulars im aktiven Antrag (Kennung der Angabe → Ausnahme). Nur mit
 * Projekt – ohne Projektdatei gibt es keinen Antrag, in dem sie stehen könnten.
 */
export function useAusnahmen(offen: Pick<OffenesFormular, 'projekt' | 'pfad'> | null): Record<string, Ausnahme> {
  const alle = useAntrag((s) => s.projektdatei?.ausnahmen);
  return useMemo(() => (offen?.projekt ? (ausnahmenFuer(alle, formularSchluessel(offen.pfad)) ?? LEER) : LEER), [alle, offen?.projekt, offen?.pfad]);
}

/** wie useAusnahmen, außerhalb von Komponenten */
export function ausnahmenVon(offen: Pick<OffenesFormular, 'projekt' | 'pfad'> | null): Record<string, Ausnahme> {
  if (!offen?.projekt) return LEER;
  return ausnahmenFuer(useAntrag.getState().projektdatei?.ausnahmen, formularSchluessel(offen.pfad)) ?? LEER;
}

/** Ausnahme im aktiven Antrag setzen bzw. zurücknehmen (null) */
export const ausnahmeSetzen = (offen: Pick<OffenesFormular, 'pfad'>, id: string, ausnahme: Ausnahme | null) => useAntrag.getState().ausnahmeSetzen(formularSchluessel(offen.pfad), id, ausnahme);
