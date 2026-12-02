import { useMemo } from 'react';
import { bestaetigen } from '@core/ui/Rueckfrage';
import { useAva } from '../../store';
import { vertragsPositionen } from '../../lv/vertrag';

/**
 * Festgeschriebene Positionen des Auftrags-LV (Auftrag und beauftragte Nachträge) – leer ohne Auftrag oder wenn die
 * Festschreibung für die Sitzung aufgehoben ist. Felder dieser Positionen zeigen ihre Angaben nur an.
 */
export function useVertragGesperrt(): Set<string> {
  const lv = useAva((s) => s.lv?.lv);
  const frei = useAva((s) => s.vertragFrei);
  return useMemo(() => (lv && !frei ? vertragsPositionen(lv) : new Set<string>()), [lv, frei]);
}

/** Hinweis über dem LV, solange ein Auftrag vermerkt ist: festgeschrieben bzw. zur Korrektur freigegeben */
export function VertragHinweis() {
  const auftrag = useAva((s) => s.lv?.lv.auftrag);
  const bieter = useAva((s) => s.lv?.lv.bieter);
  const frei = useAva((s) => s.vertragFrei);
  if (!auftrag) return null;
  const name = bieter?.find((b) => b.id === auftrag.bieterId)?.name ?? `Bieter ${auftrag.bieterId}`;
  const freigeben = async () => {
    const ok = await bestaetigen(
      'Auftrags-LV zur Korrektur freigeben',
      `Mit der Vergabe an ${name} ist das LV festgeschrieben: Texte, LV-Mengen (Vordersätze), Einheiten, Art, Ordnungszahlen und die Preise des Auftragnehmers der beauftragten Positionen gehören zum Vertrag. Freigeben nur, um einen Fehler zu berichtigen – geänderte oder zusätzliche Leistungen gehören in einen Nachtrag, abweichende Mengen ins Aufmaß. Die Freigabe gilt, bis das LV wieder geöffnet wird.`,
      'Freigeben',
      true,
    );
    if (ok) useAva.getState().setVertragFrei(true);
  };
  return frei ? (
    <div className="meldung warnung ava-vertrag-hinweis">
      <span>Auftrags-LV zur Korrektur freigegeben – beauftragte Positionen lassen sich ändern.</span>
      <button className="small" onClick={() => useAva.getState().setVertragFrei(false)}>
        Wieder festschreiben
      </button>
    </div>
  ) : (
    <div className="meldung ava-vertrag-hinweis">
      <span>Auftrags-LV festgeschrieben (Vergabe an {name}). Änderungen über einen Nachtrag unter „Auftrag & Nachträge“.</span>
      <button className="small" onClick={() => void freigeben()}>
        Für Korrektur freigeben …
      </button>
    </div>
  );
}
