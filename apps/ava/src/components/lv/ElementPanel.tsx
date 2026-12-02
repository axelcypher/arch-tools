import { useState } from 'react';
import { frageText, meldung } from '@core/ui/Rueckfrage';
import type { Abschnitt, Hinweis, LvElement, Position, PositionsArt } from '../../lv/modell';
import { aendereElement, finde, POSITIONSARTEN } from '../../lv/modell';
import { summen } from '../../lv/rechnen';
import { gruppeVorschlag, vorlageAusHinweis, vorlageAusPosition, vorlagenAendern, vorlagenLaden } from '../../lv/textbibliothek';
import { euro } from '../../abrechnung/pruefung';
import { useAva } from '../../store';
import { Feld, TextEingabe, ZahlEingabe } from '../eingaben';
import { Langtext } from './Langtext';
import { Textbibliothek } from './Textbibliothek';

export const EINHEITEN = ['m', 'm²', 'm³', 'Stck', 'psch', 'h', 'kg', 't', 'lfm', 'St', 'Satz', 'Wo', 'Tag'];

/** Änderung der Einheit; Stunden (h, Std.) machen die Position zur Stundenlohnarbeit */
export const einheitPatch = (einheit: string): Partial<Position> => ({ einheit, ...(/^(h|std\.?)$/i.test(einheit.trim()) ? { stundenlohn: true } : {}) });

/** Eigenschaften des gewählten LV-Elements: Texte, Menge, Einheit, Art, Kostengruppe */
export function ElementPanel({ onZurueck }: { onZurueck?: () => void } = {}) {
  const offen = useAva((s) => s.lv)!;
  const auswahl = useAva((s) => s.auswahl);
  const [bibliothek, setBibliothek] = useState(false);
  const lv = offen.lv;
  const f = auswahl ? finde(lv.elemente, auswahl) : null;
  const el = f?.el;
  const setze = <T extends LvElement>(patch: Partial<T>) => {
    if (!el) return;
    useAva.getState().lvAendern((l) => ({ ...l, elemente: aendereElement(l.elemente, el.id, (e) => ({ ...e, ...patch }) as LvElement) }));
  };
  const nurAslv = offen.format === 'aslv';

  // Esc im Panel führt zurück in die Tabelle (die Felder setzen ihren Wert dabei selbst zurück)
  const tasten = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && !e.defaultPrevented && onZurueck) onZurueck();
  };

  if (!el) {
    return (
      <div className="ava-panel">
        <p className="muted">Ein Element in der Tabelle wählen, um Kurz- und Langtext, Menge, Einheit und Art zu bearbeiten.</p>
        <p className="muted small-text">Tastatur in der Tabelle: ↑/↓ wählen, Enter bearbeiten (Esc zurück), Einfg neue Position, Strg+D duplizieren, Entf entfernen, Strg+Z rückgängig, Strg+S speichern.</p>
      </div>
    );
  }
  const pfadText = f!.pfad.map((a) => `${a.oz} ${a.kurztext}`).join(' › ');

  return (
    <div className="ava-panel" onKeyDown={tasten}>
      <div className="ava-panel-kopf">
        <span className="ava-chip">{el.art === 'position' ? 'Position' : el.art === 'abschnitt' ? 'Abschnitt' : (el as Hinweis).vorbemerkung ? 'Vorbemerkung' : 'Hinweis'}</span>
        {pfadText && <span className="muted small-text">{pfadText}</span>}
      </div>
      {el.art !== 'hinweis' && (
        <Feld label="OZ" hinweis={el.art === 'position' ? `Stellen nach der Maske: ${lv.ozMaske.position.stellen}` : undefined}>
          <TextEingabe wert={el.oz} onChange={(oz) => setze<Position | Abschnitt>({ oz })} className="ava-oz-eingabe" />
        </Feld>
      )}
      <Feld label={el.art === 'position' ? 'Kurztext' : el.art === 'abschnitt' ? 'Bezeichnung' : 'Überschrift'}>
        <TextEingabe wert={el.kurztext} onChange={(kurztext) => setze({ kurztext })} feld="kurztext" />
      </Feld>
      {el.art === 'position' && <PositionFelder pos={el} setze={setze} nurAslv={nurAslv} />}
      {el.art === 'hinweis' && (
        <label className="toggle">
          <input type="checkbox" checked={!!el.vorbemerkung} onChange={(e) => setze<Hinweis>({ vorbemerkung: e.target.checked })} /> Vorbemerkung (vor der Gliederung)
        </label>
      )}
      {el.art === 'abschnitt' && <AbschnittInfo a={el} />}
      <div className="field">
        <span className="field-label">{el.art === 'position' ? 'Langtext' : 'Text'}</span>
        <Langtext key={el.id} wert={el.langtext} onChange={(langtext) => setze({ langtext })} />
      </div>
      {el.art !== 'abschnitt' && (
        <div className="button-row">
          <button className="small" onClick={() => setBibliothek(true)} title={el.art === 'position' ? 'Kurz- und Langtext aus den Vorlagetexten übernehmen' : 'Überschrift und Text aus den Vorlagetexten übernehmen'}>
            Text aus Vorlage …
          </button>
          <button
            className="small"
            onClick={async () => {
              try {
                const gruppen = [...new Set((await vorlagenLaden()).map((v) => v.gruppe).filter(Boolean))].sort();
                const gruppe = await frageText(
                  'Als Vorlage speichern',
                  gruppeVorschlag(lv),
                  'Speichern',
                  `Gruppe in den Vorlagetexten – frei wählbar.${gruppen.length ? ` Vorhandene Gruppen: ${gruppen.join(', ')}.` : ''}`,
                );
                if (!gruppe) return;
                await vorlagenAendern((v) => [...v, el.art === 'position' ? vorlageAusPosition(el, gruppe) : vorlageAusHinweis(el, gruppe)]);
                await meldung('Als Vorlage gespeichert', `„${el.kurztext}“ steht jetzt in den Vorlagetexten (Gruppe „${gruppe}“).`);
              } catch (e) {
                await meldung('Vorlage nicht gespeichert', 'Die Vorlagetexte ließen sich nicht schreiben.', e);
              }
            }}
            title={`${el.art === 'position' ? 'Diese Position' : el.vorbemerkung ? 'Diese Vorbemerkung' : 'Diesen Hinweis'} in die Vorlagetexte des Büros aufnehmen`}
          >
            Als Vorlage speichern …
          </button>
        </div>
      )}
      {bibliothek && el.art === 'position' && (
        <Textbibliothek
          ersetzen
          arten={['position']}
          onClose={() => setBibliothek(false)}
          onUebernehmen={(v) => setze<Position>({ kurztext: v.kurztext, langtext: v.langtext, ...(v.einheit ? { einheit: v.einheit } : {}), ...(v.kostengruppe ? { kostengruppe: v.kostengruppe } : {}) })}
        />
      )}
      {bibliothek && el.art === 'hinweis' && (
        <Textbibliothek ersetzen arten={['vorbemerkung', 'hinweis']} startArt={el.vorbemerkung ? 'vorbemerkung' : 'hinweis'} onClose={() => setBibliothek(false)} onUebernehmen={(v) => setze<Hinweis>({ kurztext: v.kurztext, langtext: v.langtext })} />
      )}
    </div>
  );
}

function PositionFelder({ pos, setze, nurAslv }: { pos: Position; setze: (p: Partial<Position>) => void; nurAslv: boolean }) {
  const offen = useAva((s) => s.lv)!;
  const gb = summen(offen.lv).positionen.get(pos.id)?.get(0);
  const kgs = [...new Set(collectKg(offen.lv.elemente))].sort();
  return (
    <>
      <div className="feldraster buendig fuellend ava-feld-reihe">
        <Feld label="Menge">
          <ZahlEingabe wert={pos.menge} onChange={(menge) => setze({ menge })} />
        </Feld>
        <Feld label="Einheit">
          <TextEingabe wert={pos.einheit} onChange={(einheit) => setze(einheitPatch(einheit))} liste="ava-einheiten" />
          <datalist id="ava-einheiten">
            {EINHEITEN.map((e) => (
              <option key={e} value={e} />
            ))}
          </datalist>
        </Feld>
        <Feld label="EP Kostenansatz">
          <ZahlEingabe wert={pos.preise['0']?.ep ?? null} stellen={2} onChange={(ep) => setze({ preise: { ...pos.preise, '0': { ...pos.preise['0'], ep } } })} />
        </Feld>
      </div>
      <div className="feldraster buendig fuellend ava-feld-reihe">
        <Feld label="Art der Position" hinweis={POSITIONSARTEN.find((a) => a.id === pos.positionsart)?.text}>
          <select value={pos.positionsart} onChange={(e) => setze({ positionsart: e.target.value as PositionsArt })}>
            {POSITIONSARTEN.map((a) => (
              <option key={a.id} value={a.id} disabled={nurAslv && a.nurEigen && a.id !== pos.positionsart} title={nurAslv && a.nurEigen ? 'Nur im eigenen LV-Format – die LV-Datei kennt nur Normal- und Bedarfspositionen' : a.text}>
                {a.name}
                {nurAslv && a.nurEigen ? ' (nur eigenes Format)' : ''}
              </option>
            ))}
          </select>
        </Feld>
        <Feld label="Kostengruppe (DIN 276)">
          <TextEingabe wert={pos.kostengruppe} onChange={(kostengruppe) => setze({ kostengruppe: kostengruppe.trim() || undefined })} liste="ava-kg" />
          <datalist id="ava-kg">
            {kgs.map((k) => (
              <option key={k} value={k} />
            ))}
          </datalist>
        </Feld>
        <Feld label="Nachtrag" hinweis="0 = Hauptauftrag">
          <ZahlEingabe wert={pos.nachtrag ?? 0} onChange={(n) => setze({ nachtrag: n ? Math.round(n) : undefined })} />
        </Feld>
      </div>
      <div className="ava-panel-summe">
        Gesamtbetrag Kostenansatz: <strong>{gb !== undefined ? euro(gb) : '—'}</strong>
      </div>
    </>
  );
}

function collectKg(el: LvElement[]): string[] {
  return el.flatMap((e) => (e.art === 'abschnitt' ? collectKg(e.kinder) : e.art === 'position' && e.kostengruppe ? [e.kostengruppe] : []));
}

function AbschnittInfo({ a }: { a: Abschnitt }) {
  const offen = useAva((s) => s.lv)!;
  const s = summen(offen.lv).abschnitte.get(a.id);
  const anzahl = (function zaehle(el: LvElement[]): number {
    return el.reduce((n, e) => n + (e.art === 'position' ? 1 : e.art === 'abschnitt' ? zaehle(e.kinder) : 0), 0);
  })(a.kinder);
  return (
    <div className="ava-panel-summe">
      {anzahl} Position(en) · Summe Kostenansatz: <strong>{euro(s?.get(0) ?? 0)}</strong>
    </div>
  );
}
