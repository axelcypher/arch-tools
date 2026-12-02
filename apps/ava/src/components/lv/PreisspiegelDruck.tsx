import { useMemo } from 'react';
import { heuteIso } from '../../lv/modell';
import { rangfolge, summen, abstandText } from '../../lv/rechnen';
import { datumDE, euro } from '../../abrechnung/pruefung';
import { useAva } from '../../store';
import { Druck } from '../Druck';
import { Preisspiegel } from './Angebote';

/** Preisspiegel zum Drucken (A4 quer) mit Rangfolge und Vergabevorschlag */
export function PreisspiegelDruck({ onClose, nurAbschnitte = false }: { onClose: () => void; nurAbschnitte?: boolean }) {
  const offen = useAva((s) => s.lv)!;
  const projekt = useAva((s) => s.projekt)!;
  const lv = offen.lv;
  const s = useMemo(() => summen(lv), [lv]);
  const rang = useMemo(() => rangfolge(lv, s), [lv, s]);
  return (
    <Druck titel="Preisspiegel" zusatz={`Preisspiegel ${lv.kopf.bezeichnung}`} onClose={onClose}>
      <div className="ava-lvd-kopf">
        <div>
          <div className="muted">
            {projekt.meta.projektcode} {projekt.meta.vorhaben || projekt.name}
          </div>
          <h1>
            {nurAbschnitte ? 'Preisspiegel (Abschnitte)' : 'Preisspiegel'} {lv.kopf.bezeichnung}
          </h1>
        </div>
        <div className="muted">Stand {datumDE(heuteIso())}</div>
      </div>
      <Preisspiegel druck nurAbschnitte={nurAbschnitte} />
      <h3>Rangfolge</h3>
      <table className="summary-table text ava-rang-tabelle">
        <thead>
          <tr>
            <th>Rang</th>
            <th>Bieter</th>
            <th className="num">netto nach Nachlass</th>
            <th className="num">brutto</th>
            <th className="num">Abstand zum Ersten</th>
          </tr>
        </thead>
        <tbody>
          {rang.map((r) => (
            <tr key={r.id}>
              <td>{r.rang}.</td>
              <td>
                {lv.bieter.find((b) => b.id === r.id)?.name}
                {r.unvollstaendig ? ` – unvollständig (${r.ohnePreis} fehlende Preise)` : ''}
              </td>
              <td className="num">{euro(r.netto)}</td>
              <td className="num">{euro(s.bieter.get(r.id)?.brutto)}</td>
              <td className="num">{abstandText(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rang.some((r) => r.unvollstaendig) && (
        <p className="small-text">Unvollständige Angebote (fehlende Preise) stehen hinter den vollständigen; ihre Summe ist nicht vergleichbar – Ausschluss prüfen (§ 16a Abs. 2 VOB/A).</p>
      )}
      {s.bieter.get(0) && <p className="muted small-text">Kostenansatz (bepreistes LV): {euro(s.bieter.get(0)!.brutto)} brutto</p>}
    </Druck>
  );
}
