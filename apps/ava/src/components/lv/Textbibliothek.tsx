import { useEffect, useMemo, useState } from 'react';
import { Modal } from '@core/ui/Dialog';
import { bestaetigen, frageText, meldung } from '@core/ui/Rueckfrage';
import { alsText } from '../../format/rtf';
import type { VorlagenArt, Vorlagetext } from '../../lv/textbibliothek';
import { gruppeSetzen, gruppeUmbenennen, gruppeVorschlag, VORLAGEN_ART_MEHRZAHL, VORLAGEN_ART_NAME, vorlagenAendern, vorlagenArt, vorlagenAusLv, vorlagenLaden, vorlagenSuchen } from '../../lv/textbibliothek';
import { useAva } from '../../store';
import { zahlDE } from '../eingaben';

const ALLE_ARTEN: VorlagenArt[] = ['position', 'vorbemerkung', 'hinweis'];

/** Vorlagetexte des Büros (Positionen, Vorbemerkungen, Hinweise): suchen, übernehmen, aus dem LV füllen, pflegen.
 *  `arten` beschränkt die Auswahl (z. B. nur Positionen, wenn die Texte einer Position ersetzt werden) */
export function Textbibliothek({
  onClose,
  onUebernehmen,
  ersetzen = false,
  arten = ALLE_ARTEN,
  startArt = '',
}: {
  onClose: () => void;
  onUebernehmen: (v: Vorlagetext) => void;
  ersetzen?: boolean;
  arten?: VorlagenArt[];
  /** vorgewählter Art-Filter (z. B. Vorbemerkungen an einer Vorbemerkung) */
  startArt?: VorlagenArt | '';
}) {
  const [liste, setListe] = useState<Vorlagetext[] | null>(null);
  const [suche, setSuche] = useState('');
  const [gruppe, setGruppe] = useState('');
  const [art, setArt] = useState<VorlagenArt | ''>(startArt);
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  const lv = useAva((s) => s.lv);

  useEffect(() => {
    vorlagenLaden().then(setListe, (e) => {
      setListe([]);
      void meldung('Vorlagetexte nicht lesbar', 'Die Vorlagetexte im gemeinsamen Konfigurationsordner ließen sich nicht lesen.', e);
    });
  }, []);

  const gruppen = useMemo(() => [...new Set((liste ?? []).map((v) => v.gruppe))].sort(), [liste]);
  const treffer = useMemo(() => vorlagenSuchen(liste ?? [], suche, gruppe || undefined, art ? [art] : arten), [liste, suche, gruppe, art, arten]);
  const v = treffer.find((x) => x.id === gewaehlt) ?? treffer[0];

  /** Tastatur im Suchfeld: ↑/↓ durch die Treffer, Enter übernimmt */
  const tasten = (e: React.KeyboardEvent) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && treffer.length) {
      e.preventDefault();
      const i = treffer.findIndex((x) => x.id === v?.id);
      const n = treffer[Math.max(0, Math.min(treffer.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
      setGewaehlt(n.id);
      document.getElementById(`ava-vorlage-${n.id}`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && v) {
      e.preventDefault();
      onUebernehmen(v);
      onClose();
    }
  };

  const ausLv = async () => {
    if (!lv) return;
    const g = await frageText('Aus diesem LV übernehmen', gruppeVorschlag(lv.lv), 'Übernehmen', `Gruppe in den Vorlagetexten – frei wählbar.${gruppen.length ? ` Vorhandene Gruppen: ${gruppen.join(', ')}.` : ''}`);
    if (!g) return;
    let neu: Vorlagetext[];
    // die neuen Einträge im Schreibvorgang zählen (andere Arbeitsplätze können inzwischen geschrieben haben)
    let neue: Vorlagetext[] = [];
    try {
      neu = await vorlagenAendern((alt) => {
        neue = vorlagenAusLv(lv.lv, g, alt);
        return [...alt, ...neue];
      });
    } catch (e) {
      return void meldung('Vorlagetexte nicht ergänzt', 'Die Vorlagetexte ließen sich nicht schreiben.', e);
    }
    const dazu = neue.length;
    setListe(neu);
    const zahl = (n: number, eins: string, mehr: string) => (n ? `${n} ${n === 1 ? eins : mehr}` : '');
    const teile = [
      zahl(neue.filter((x) => vorlagenArt(x) === 'position').length, 'Position', 'Positionen'),
      zahl(neue.filter((x) => vorlagenArt(x) === 'vorbemerkung').length, 'Vorbemerkung', 'Vorbemerkungen'),
      zahl(neue.filter((x) => vorlagenArt(x) === 'hinweis').length, 'Hinweis', 'Hinweise'),
    ].filter(Boolean);
    const aufzaehlung = teile.length > 1 ? `${teile.slice(0, -1).join(', ')} und ${teile[teile.length - 1]}` : teile[0];
    await meldung('Vorlagetexte ergänzt', dazu ? `${aufzaehlung} aus „${lv.lv.kopf.bezeichnung}“ in die Gruppe „${g}“ übernommen.` : 'Alle Positionen, Vorbemerkungen und Hinweise dieses LV stehen schon in den Vorlagetexten.');
  };

  /** Art-Marke in der Liste nur, wenn mehrere Arten gemischt erscheinen – dann an jedem Eintrag */
  const zeigeArt = arten.length > 1 && !art;
  const nebentext = (x: Vorlagetext) => [x.einheit && `Einheit ${x.einheit}`, x.kostengruppe && `KG ${x.kostengruppe}`, x.richtpreis !== undefined && `Richtpreis ${zahlDE(x.richtpreis, 2)} €`].filter(Boolean).join(' · ');
  /** Leere Liste: „Keine Treffer“ nur, wenn Suche oder Filter etwas wegnehmen, sonst sagen, wie Vorlagen entstehen */
  const leerText = () => {
    const vorhanden = vorlagenSuchen(liste ?? [], '', undefined, art ? [art] : arten).length;
    if (vorhanden) return 'Keine Treffer.';
    const welche = art ? [art] : arten;
    if (liste?.length || welche.every((a) => a !== 'position'))
      return `Noch keine Vorlagen für ${welche.map((a) => VORLAGEN_ART_MEHRZAHL[a]).join(' und ')} – im Eigenschaftsbereich „Als Vorlage speichern …“ oder „Aus diesem LV übernehmen …“.`;
    return 'Noch keine Vorlagetexte – „Aus diesem LV übernehmen …“ oder im Eigenschaftsbereich „Als Vorlage speichern …“.';
  };

  const gruppeNeuBenennen = async () => {
    if (!gruppe) return;
    const neu = await frageText('Gruppe umbenennen', gruppe, 'Umbenennen', `Alle Vorlagen der Gruppe „${gruppe}“ bekommen den neuen Namen. Heißt schon eine Gruppe so, werden beide zusammengeführt.`);
    if (!neu || neu === gruppe) return;
    if (gruppen.includes(neu) && !(await bestaetigen('Gruppen zusammenführen?', `Die Gruppe „${neu}“ gibt es schon. Die Vorlagen aus „${gruppe}“ kommen dazu.`, 'Zusammenführen'))) return;
    try {
      setListe(await vorlagenAendern((alt) => gruppeUmbenennen(alt, gruppe, neu)));
      setGruppe(neu);
    } catch (e) {
      await meldung('Gruppe nicht umbenannt', 'Die Vorlagetexte ließen sich nicht schreiben.', e);
    }
  };
  const gruppeAendern = async (x: Vorlagetext) => {
    const neu = await frageText('Gruppe ändern', x.gruppe, 'Ändern', `Gruppe für „${x.kurztext}“ – frei wählbar.${gruppen.length ? ` Vorhandene Gruppen: ${gruppen.join(', ')}.` : ''}`);
    if (!neu || neu === x.gruppe) return;
    try {
      setListe(await vorlagenAendern((alt) => gruppeSetzen(alt, x.id, neu)));
    } catch (e) {
      await meldung('Gruppe nicht geändert', 'Die Vorlagetexte ließen sich nicht schreiben.', e);
    }
  };

  const entfernen = async (x: Vorlagetext) => {
    if (!(await bestaetigen('Vorlage entfernen?', `„${x.kurztext}“ aus den Vorlagetexten des Büros entfernen?`, 'Entfernen', true))) return;
    setListe(await vorlagenAendern((alt) => alt.filter((y) => y.id !== x.id)));
  };

  return (
    <Modal kopf titel="Vorlagetexte" onClose={onClose} breit className="ava-bibliothek">
      <div className="ava-bib-filter">
        <input
          autoFocus
          type="search"
          placeholder="Suchen in Kurz- und Langtext …"
          aria-label="Vorlagetexte durchsuchen – ↑/↓ wählen, Enter übernimmt"
          aria-controls="ava-vorlagen"
          aria-activedescendant={v ? `ava-vorlage-${v.id}` : undefined}
          value={suche}
          onChange={(e) => setSuche(e.target.value)}
          onKeyDown={tasten}
        />
        <select value={gruppe} onChange={(e) => setGruppe(e.target.value)} aria-label="Gruppe">
          <option value="">alle Gruppen</option>
          {gruppen.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        {gruppe && (
          <button onClick={() => void gruppeNeuBenennen()} title={`Gruppe „${gruppe}“ umbenennen (alle Vorlagen darin)`}>
            Gruppe umbenennen …
          </button>
        )}
        {arten.length > 1 && (
          <select value={art} onChange={(e) => setArt(e.target.value as VorlagenArt | '')} aria-label="Art">
            <option value="">alle Arten</option>
            {arten.map((a) => (
              <option key={a} value={a}>
                {VORLAGEN_ART_MEHRZAHL[a]}
              </option>
            ))}
          </select>
        )}
        {lv && (
          <button onClick={() => void ausLv()} title="Alle Positionen, Vorbemerkungen und Hinweise des geöffneten LV als Vorlagen aufnehmen (gleiche Texte nur einmal)">
            Aus diesem LV übernehmen …
          </button>
        )}
      </div>
      <div className="ava-bib-koerper">
        <ul className="list ava-bib-liste" id="ava-vorlagen" role="listbox" aria-label="Vorlagetexte">
          {liste === null && <li className="muted">Wird gelesen …</li>}
          {liste && !treffer.length && <li className="muted">{leerText()}</li>}
          {treffer.map((x) => (
            <li key={x.id} id={`ava-vorlage-${x.id}`} role="option" aria-selected={x.id === v?.id} className={x.id === v?.id ? 'active' : ''} onClick={() => setGewaehlt(x.id)} onDoubleClick={() => (onUebernehmen(x), onClose())}>
              <span className="muted small-text">
                {x.gruppe}
                {zeigeArt && <span className="ava-chip">{VORLAGEN_ART_NAME[vorlagenArt(x)]}</span>}
              </span>
              <div>{x.kurztext}</div>
            </li>
          ))}
        </ul>
        <div className="ava-bib-vorschau">
          {v ? (
            <>
              <h3 className="ava-bib-titel">{v.kurztext}</h3>
              {nebentext(v) && <div className="muted small-text">{nebentext(v)}</div>}
              <pre className="ava-bib-text">{alsText(v.langtext)}</pre>
              <div className="button-row">
                <button className="primary" onClick={() => (onUebernehmen(v), onClose())}>
                  {ersetzen ? 'Texte übernehmen' : `Als ${VORLAGEN_ART_NAME[vorlagenArt(v)]} einfügen`}
                </button>
                <button className="small" onClick={() => void gruppeAendern(v)} title="Diese Vorlage einer anderen oder neuen Gruppe zuordnen">
                  Gruppe ändern …
                </button>
                <span className="tb-spacer" />
                <button className="small danger" onClick={() => void entfernen(v)} title="Diese Vorlage aus den Vorlagetexten des Büros entfernen">
                  Vorlage entfernen
                </button>
              </div>
            </>
          ) : (
            <p className="muted">Eine Vorlage wählen.</p>
          )}
        </div>
      </div>
      <div className="dialog-buttons">
        <button onClick={onClose}>Schließen</button>
      </div>
    </Modal>
  );
}
