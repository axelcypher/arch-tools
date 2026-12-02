import { useId, useState } from 'react';
import type { Ausnahme } from '../ausnahmen';
import { GRUND_MAX, tagText } from '../ausnahmen';
import { tagVon } from '../antrag';
import { Modal } from '@core/ui/Dialog';

/** Tooltip bzw. Zeile zur Ausnahme: „Bewusst ausgenommen am 02.12.2026: Abstimmung …“ */
export const ausnahmeText = (a: Ausnahme) => `Bewusst ausgenommen am ${tagText(a.am)}: ${a.grund}`;

/**
 * Dialog „Angabe bewusst ausnehmen“: verlangt eine Begründung (wer hat wann zugestimmt) und nennt die Folgen – die
 * Angabe zählt im Antrag nicht mehr als offen, der Vordruck bleibt unverändert.
 */
export function AusnahmeDialog({ titel, antrag, onAbbrechen, onAusnehmen }: { titel: string; antrag?: string; onAbbrechen: () => void; onAusnehmen: (a: Ausnahme) => Promise<boolean> }) {
  const [grund, setGrund] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const beschreibung = useId();
  const feld = useId();
  const sauber = grund.trim();
  const los = async () => {
    if (!sauber || laeuft) return;
    setLaeuft(true);
    const ok = await onAusnehmen({ grund: sauber.slice(0, GRUND_MAX), am: tagVon(new Date()), titel });
    if (!ok) setLaeuft(false);
  };
  return (
    <Modal titel="Angabe bewusst ausnehmen" kopf onClose={laeuft ? undefined : onAbbrechen} klickDaneben={false} beschreibung={beschreibung} className="fo-ausnahme-dialog">
      <p id={beschreibung} className="small-text">
        <strong>{titel}</strong> zählt danach{antrag ? ` im Antrag ${antrag}` : ''} nicht mehr als offen – Füllstand, „Was fehlt noch?“ und die Vollständigkeit des Antrags führen sie als „bewusst
        ausgenommen“. Der Vordruck, Druck und PDF bleiben unverändert; die Abstimmung mit der Behörde gehört ins Anschreiben. Zurücknehmen geht jederzeit.
      </p>
      <label className="fo-ausnahme-feld" htmlFor={feld}>
        <span className="field-label">Begründung (Pflicht)</span>
      </label>
      <textarea
        id={feld}
        rows={3}
        maxLength={GRUND_MAX}
        value={grund}
        placeholder="z. B. Verzicht nach Abstimmung mit der Bauaufsicht Musterstadt (Frau Beispiel) am 02.12.2026"
        onChange={(e) => setGrund(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void los();
        }}
      />
      <p className="muted small-text">Wird mit Datum in der Projektdatei gespeichert und gilt für alle im Büro.</p>
      <div className="dialog-buttons">
        <button disabled={laeuft} onClick={onAbbrechen}>
          Abbrechen
        </button>
        <button className="primary" disabled={!sauber || laeuft} title={sauber ? 'Strg+Enter' : 'Bitte zuerst eine Begründung eintragen'} onClick={() => void los()}>
          Ausnehmen
        </button>
      </div>
    </Modal>
  );
}
