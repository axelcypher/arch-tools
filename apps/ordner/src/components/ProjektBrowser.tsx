import { useEffect, useMemo, useRef, useState } from 'react';
import { dateiOeffnen, dateiZeigen } from '@core/platform/projektordner';
import { inAppOeffnen, inAppOeffnenMoeglich } from '@core/platform/rahmen';
import { logger } from '@core/platform/log';
import { Flaeche, Karte } from '@core/ui/Karte';
import { BreitenLeiste } from '@core/ui/Leiste';
import type { MenuePunkt } from '@core/ui/Menue';
import { zeigeMenue } from '@core/ui/Menue';
import { meldung } from '@core/ui/Rueckfrage';
import { Symbol } from '@core/ui/Symbol';
import type { BrowserEintrag, Sortierung, Spalte, SuiteApp } from '../browser';
import { dateiTyp, datumText, groesseText, inhalt, pfadTeile, sortieren, suchen, suiteApps, symbolFuer, unterordner } from '../browser';
import { oeffneOrdner, verbinde } from '../dateisystem';
import type { GeladenerOrdner } from '../projekt';

const log = logger('projektbrowser');

/** so viele Treffer zeigt die Suche höchstens (der Rest: „Suche eingrenzen“) */
const MAX_TREFFER = 500;

/** Zugriff auf das System – austauschbar für Tests */
export interface BrowserAktionen {
  /** Datei mit dem Standardprogramm öffnen */
  oeffnen(root: string, pfad: string): Promise<void>;
  /** Datei im Dateimanager zeigen */
  zeigen(root: string, pfad: string): Promise<void>;
  /** Ordner im Dateimanager öffnen (vollständiger Pfad) */
  ordnerOeffnen(pfad: string): Promise<void>;
  /** Datei in einer App der Suite öffnen – null, wenn es keine Rahmen-App gibt (einzeln installiertes ATLAS) */
  inApp: ((app: SuiteApp['id'], root: string, pfad: string) => void) | null;
}

const systemAktionen = (): BrowserAktionen => ({
  oeffnen: dateiOeffnen,
  zeigen: dateiZeigen,
  ordnerOeffnen: oeffneOrdner,
  inApp: inAppOeffnenMoeglich() ? (app, root, pfad) => inAppOeffnen(app, root, pfad) : null,
});

const SPALTEN: { id: Spalte; text: string; num?: true }[] = [
  { id: 'name', text: 'Name' },
  { id: 'geaendert', text: 'Geändert' },
  { id: 'typ', text: 'Typ' },
  { id: 'groesse', text: 'Größe', num: true },
];

/**
 * Projektbrowser: den Projektordner durchsehen wie im Explorer – links der Ordnerbaum, rechts der Inhalt des Ordners mit
 * Pfadleiste, Zurück/Vor/Nach oben, Suche (mit Unterordnern) und sortierbaren Spalten. Doppelklick bzw. Enter öffnet:
 * Ordner hier, Projektdateien und LV in der App der Suite (in Arkly), alles andere mit dem Standardprogramm. Der
 * Browser liest nur; angelegt, verschoben oder gelöscht wird nichts.
 */
export function ProjektBrowser({
  projekt,
  liest,
  onNeuLesen,
  aktionen: aktionenVorgabe,
}: {
  projekt: GeladenerOrdner;
  /** der Projektordner wird gerade (neu) gelesen */
  liest?: boolean;
  onNeuLesen: () => void;
  aktionen?: BrowserAktionen;
}) {
  const aktionen = useMemo(() => aktionenVorgabe ?? systemAktionen(), [aktionenVorgabe]);
  // im Browser (ohne Desktop-App) gibt es keinen Pfad – nichts lässt sich öffnen
  const desktop = !!projekt.pfad;
  const [ordner, setOrdner] = useState('');
  const [verlauf, setVerlauf] = useState<{ zurueck: string[]; vor: string[] }>({ zurueck: [], vor: [] });
  const [auswahl, setAuswahl] = useState<string | null>(null);
  const [suche, setSuche] = useState('');
  const [sortierung, setSortierung] = useState<Sortierung>({ spalte: 'name', ab: false });
  const [offen, setOffen] = useState<Set<string>>(() => new Set());
  const [status, setStatus] = useState<string | null>(null);
  const liste = useRef<HTMLTableSectionElement>(null);

  // anderes Projekt: von vorn
  useEffect(() => {
    setOrdner('');
    setVerlauf({ zurueck: [], vor: [] });
    setAuswahl(null);
    setSuche('');
    setOffen(new Set());
  }, [projekt.pfad, projekt.name]);
  // der Ordner ist beim neuen Lesen verschwunden (umbenannt, gelöscht): zum nächsten vorhandenen darüber
  useEffect(() => {
    if (!ordner || projekt.eintraege.some((e) => e.ordner && e.pfad === ordner)) return;
    const teile = ordner.split('/');
    while (teile.length && !projekt.eintraege.some((e) => e.ordner && e.pfad === teile.join('/'))) teile.pop();
    setOrdner(teile.join('/'));
  }, [projekt.eintraege, ordner]);

  const sucht = !!suche.trim();
  const roh = useMemo(() => (sucht ? suchen(projekt.eintraege, ordner, suche) : inhalt(projekt.eintraege, ordner)), [projekt.eintraege, ordner, suche, sucht]);
  const zeilen = useMemo(() => sortieren(roh, sortierung).slice(0, MAX_TREFFER), [roh, sortierung]);
  const anzahl = { ordner: roh.filter((e) => e.ordner).length, dateien: roh.filter((e) => !e.ordner).length };

  const gehe = (ziel: string, merken = true) => {
    if (ziel === ordner && !sucht) return;
    if (merken) setVerlauf((v) => ({ zurueck: [...v.zurueck, ordner].slice(-50), vor: [] }));
    setOrdner(ziel);
    setSuche('');
    setAuswahl(null);
    // im Baum aufklappen, was zum Ziel führt
    setOffen((o) => {
      const neu = new Set(o);
      const teile = ziel.split('/');
      for (let i = 1; i < teile.length; i++) neu.add(teile.slice(0, i).join('/'));
      return neu;
    });
  };
  const zurueck = () => {
    const z = verlauf.zurueck[verlauf.zurueck.length - 1];
    if (z === undefined) return;
    setVerlauf((v) => ({ zurueck: v.zurueck.slice(0, -1), vor: [ordner, ...v.vor] }));
    gehe(z, false);
  };
  const vor = () => {
    const z = verlauf.vor[0];
    if (z === undefined) return;
    setVerlauf((v) => ({ zurueck: [...v.zurueck, ordner], vor: v.vor.slice(1) }));
    gehe(z, false);
  };
  const hoch = () => ordner && gehe(ordner.split('/').slice(0, -1).join('/'));

  const fehler = (titel: string, e: unknown) => {
    log.warn(titel, e instanceof Error ? e.message : String(e));
    void meldung(titel, e instanceof Error ? e.message : String(e));
  };

  /** Datei öffnen – in der App der Suite (`app`, sonst die übliche) oder mit dem Standardprogramm (`app === null`) */
  const dateiOeffnenMit = (e: BrowserEintrag, app?: SuiteApp | null) => {
    if (!desktop) return;
    const ziel = app === undefined ? suiteApps(e.name)[0] : app;
    if (ziel && aktionen.inApp) {
      log.info(`In ${ziel.name} öffnen: ${e.pfad}`);
      aktionen.inApp(ziel.id, projekt.pfad, e.pfad);
      setStatus(`„${e.name}“ wird in ${ziel.name} geöffnet …`);
      return;
    }
    log.info(`Mit dem Standardprogramm öffnen: ${e.pfad}`);
    setStatus(`„${e.name}“ wird geöffnet …`);
    aktionen.oeffnen(projekt.pfad, e.pfad).catch((x) => fehler('Datei ließ sich nicht öffnen', x));
  };
  const oeffnen = (e: BrowserEintrag) => (e.ordner ? gehe(e.pfad) : dateiOeffnenMit(e));
  const imExplorer = (e: BrowserEintrag | null) => {
    if (!desktop) return;
    if (!e) return void aktionen.ordnerOeffnen(ordner ? verbinde(projekt.pfad, ordner) : projekt.pfad).catch((x) => fehler('Ordner ließ sich nicht öffnen', x));
    if (e.ordner) return void aktionen.ordnerOeffnen(verbinde(projekt.pfad, e.pfad)).catch((x) => fehler('Ordner ließ sich nicht öffnen', x));
    aktionen.zeigen(projekt.pfad, e.pfad).catch((x) => fehler('Datei ließ sich nicht zeigen', x));
  };
  const pfadKopieren = (e: BrowserEintrag) => {
    const voll = projekt.pfad ? verbinde(projekt.pfad, e.pfad) : e.pfad;
    void navigator.clipboard?.writeText(voll).then(
      () => setStatus(`Pfad kopiert: ${voll}`),
      () => setStatus('Der Pfad ließ sich nicht kopieren.'),
    );
  };

  const kontextPunkte = (e: BrowserEintrag): MenuePunkt[] => {
    const nurDesktop = desktop ? {} : { deaktiviert: true, hinweis: 'nur in der Desktop-App' };
    if (e.ordner)
      return [
        { text: 'Öffnen', symbol: 'ordnerOffen', tasten: 'Enter', aktion: () => gehe(e.pfad) },
        { text: 'Im Explorer öffnen', symbol: 'extern', ...nurDesktop, aktion: () => imExplorer(e) },
        { trenner: true },
        { text: 'Pfad kopieren', symbol: 'kopie', aktion: () => pfadKopieren(e) },
      ];
    const apps = aktionen.inApp ? suiteApps(e.name) : [];
    return [
      ...(apps.length
        ? apps.map((a, i): MenuePunkt => ({ text: `In ${a.name} öffnen`, ...(i === 0 ? { tasten: 'Enter' } : {}), ...nurDesktop, aktion: () => dateiOeffnenMit(e, a) }))
        : [{ text: 'Öffnen', tasten: 'Enter', ...nurDesktop, aktion: () => dateiOeffnenMit(e, null) } as MenuePunkt]),
      ...(apps.length ? [{ text: 'Mit Standardprogramm öffnen', ...nurDesktop, aktion: () => dateiOeffnenMit(e, null) } as MenuePunkt] : []),
      { trenner: true },
      ...(sucht ? [{ text: 'Ordner der Datei öffnen', symbol: 'ordnerOffen', aktion: () => gehe(e.ort) } as MenuePunkt] : []),
      { text: 'Im Explorer zeigen', symbol: 'extern', ...nurDesktop, aktion: () => imExplorer(e) },
      { text: 'Pfad kopieren', symbol: 'kopie', aktion: () => pfadKopieren(e) },
    ];
  };

  /** Tooltip der Zeile: was ein Doppelklick tut */
  const wasOeffnet = (e: BrowserEintrag) => {
    if (e.ordner) return `${e.name} – Doppelklick öffnet den Ordner`;
    if (!desktop) return e.name;
    const app = aktionen.inApp ? suiteApps(e.name)[0] : undefined;
    return `${e.name} – Doppelklick öffnet ${app ? `in ${app.name}` : 'mit dem Standardprogramm'}`;
  };

  const knoepfe = () => [...(liste.current?.querySelectorAll<HTMLButtonElement>('button.po-browser-name') ?? [])];
  const tasten = (ev: React.KeyboardEvent, e: BrowserEintrag, i: number) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      oeffnen(e);
    } else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      const k = knoepfe();
      const n = ev.key === 'ArrowDown' ? Math.min(i + 1, k.length - 1) : Math.max(i - 1, 0);
      k[n]?.focus();
      setAuswahl(zeilen[n]?.pfad ?? null);
    } else if (ev.key === 'Backspace' || (ev.altKey && ev.key === 'ArrowUp')) {
      ev.preventDefault();
      hoch();
    }
  };
  // Alt+Links/Rechts wie im Explorer – überall in der Karte
  const kartenTasten = (ev: React.KeyboardEvent) => {
    if (!ev.altKey) return;
    if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      zurueck();
    } else if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      vor();
    }
  };
  const sortierenNach = (spalte: Spalte) => setSortierung((s) => (s.spalte === spalte ? { spalte, ab: !s.ab } : { spalte, ab: spalte === 'geaendert' || spalte === 'groesse' }));

  const gewaehlt = zeilen.find((z) => z.pfad === auswahl) ?? null;

  /** Ordnerbaum: Unterordner eines Ordners, aufklappbar */
  const baum = (von: string, tiefe: number) => {
    const kinder = unterordner(projekt.eintraege, von);
    if (!kinder.length) return null;
    return (
      <ul className="po-baum" role={tiefe === 0 ? undefined : 'group'}>
        {kinder.map((p) => {
          const name = p.split('/').pop() ?? p;
          const hatKinder = projekt.eintraege.some((e) => e.ordner && e.pfad.startsWith(`${p}/`));
          const auf = offen.has(p);
          return (
            <li key={p}>
              <div className={`po-baum-zeile${p === ordner && !sucht ? ' aktiv' : ''}`}>
                {hatKinder ? (
                  <button
                    className="icon po-baum-pfeil"
                    aria-expanded={auf}
                    aria-label={`${name} ${auf ? 'zuklappen' : 'aufklappen'}`}
                    onClick={() =>
                      setOffen((o) => {
                        const neu = new Set(o);
                        if (!neu.delete(p)) neu.add(p);
                        return neu;
                      })
                    }
                  >
                    <Symbol name={auf ? 'pfeilUnten' : 'pfeilRechts'} />
                  </button>
                ) : (
                  <span className="po-baum-pfeil" aria-hidden />
                )}
                <button className="po-baum-name" aria-current={p === ordner && !sucht ? 'true' : undefined} title={p} onClick={() => gehe(p)}>
                  <Symbol name={p === ordner ? 'ordnerOffen' : 'ordner'} /> {name}
                </button>
              </div>
              {auf && baum(p, tiefe + 1)}
            </li>
          );
        })}
      </ul>
    );
  };

  const teile = pfadTeile(projekt.name, ordner);

  return (
    <Flaeche className="po-browser-view">
      <BreitenLeiste schluessel="ordner:leiste-browser" vorgabe={280} min={200} max={480} titel="Breite des Ordnerbaums" mitteMin={480}>
        <Karte als="aside" titel="Ordner" className="po-browser-baum">
          <div className={`po-baum-zeile po-baum-wurzel${ordner === '' && !sucht ? ' aktiv' : ''}`}>
            <button className="po-baum-name" aria-current={ordner === '' && !sucht ? 'true' : undefined} title={projekt.pfad || projekt.name} onClick={() => gehe('')}>
              <Symbol name="ordnerOffen" /> {projekt.name}
            </button>
          </div>
          {baum('', 0)}
        </Karte>
      </BreitenLeiste>
      <Karte
        als="main"
        className="po-browser"
        titel={sucht ? `Suche in „${teile[teile.length - 1].name}“` : teile[teile.length - 1].name}
        buendig
        aktionen={
          <>
            <input
              className="po-browser-suche"
              type="search"
              value={suche}
              placeholder="Suchen (mit Unterordnern) …"
              aria-label={`In „${teile[teile.length - 1].name}“ suchen, mit Unterordnern`}
              onChange={(e) => {
                setSuche(e.target.value);
                setAuswahl(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && suche) {
                  e.preventDefault();
                  e.stopPropagation();
                  setSuche('');
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  knoepfe()[0]?.focus();
                  setAuswahl(zeilen[0]?.pfad ?? null);
                }
              }}
            />
            <button className="icon" title="Neu einlesen" aria-label="Neu einlesen" disabled={liest} onClick={onNeuLesen}>
              <Symbol name="neuLaden" />
            </button>
          </>
        }
        leiste={
          <div className="po-browser-leiste" onKeyDown={kartenTasten}>
            <div className="po-browser-nav" role="group" aria-label="Navigation">
              <button className="icon" title="Zurück (Alt+Links)" aria-label="Zurück" aria-keyshortcuts="Alt+ArrowLeft" disabled={!verlauf.zurueck.length} onClick={zurueck}>
                <Symbol name="pfeilLinks" />
              </button>
              <button className="icon" title="Vor (Alt+Rechts)" aria-label="Vor" aria-keyshortcuts="Alt+ArrowRight" disabled={!verlauf.vor.length} onClick={vor}>
                <Symbol name="pfeilRechts" />
              </button>
              <button className="icon" title="Nach oben (Rücktaste)" aria-label="Nach oben" disabled={!ordner} onClick={hoch}>
                <Symbol name="nachOben" />
              </button>
            </div>
            <nav className="po-pfad" aria-label="Pfad">
              <ol>
                {teile.map((t, i) => (
                  <li key={t.pfad}>
                    {i < teile.length - 1 || sucht ? (
                      <button className="link" onClick={() => gehe(t.pfad)}>
                        {t.name}
                      </button>
                    ) : (
                      <span aria-current="location">{t.name}</span>
                    )}
                  </li>
                ))}
              </ol>
            </nav>
            {desktop && (
              <button className="small" title="Diesen Ordner im Explorer öffnen" onClick={() => imExplorer(null)}>
                <Symbol name="extern" /> Im Explorer
              </button>
            )}
          </div>
        }
        fuss={
          <div className="po-browser-fuss" role="status">
            {liest ? (
              <span className="busy">Projektordner wird gelesen …</span>
            ) : (
              <span>
                {anzahl.ordner} {anzahl.ordner === 1 ? 'Ordner' : 'Ordner'}, {anzahl.dateien} {anzahl.dateien === 1 ? 'Datei' : 'Dateien'}
                {roh.length > MAX_TREFFER && ` – die ersten ${MAX_TREFFER} gezeigt, bitte die Suche eingrenzen`}
                {gewaehlt && !gewaehlt.ordner && ` · ${gewaehlt.name}, ${groesseText(gewaehlt)}`}
              </span>
            )}
            {status && <span className="muted"> · {status}</span>}
          </div>
        }
      >
        <div onKeyDown={kartenTasten}>
          {!desktop && <p className="meldung po-browser-hinweis">Im Browser lässt sich der Ordner nur ansehen – Dateien öffnet die Desktop-App.</p>}
          <table className="summary-table text waehlbar po-browser-tabelle">
            <thead>
              <tr>
                {SPALTEN.map((s) => (
                  <th key={s.id} className={s.num ? 'num' : undefined} aria-sort={sortierung.spalte === s.id ? (sortierung.ab ? 'descending' : 'ascending') : undefined}>
                    <button className="po-sort" onClick={() => sortierenNach(s.id)} title={`Nach ${s.text} sortieren`}>
                      {s.text}
                      {sortierung.spalte === s.id && <Symbol name={sortierung.ab ? 'nachUnten' : 'nachOben'} />}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody ref={liste}>
              {zeilen.map((e, i) => (
                <tr
                  key={e.pfad}
                  aria-selected={auswahl === e.pfad}
                  onClick={() => setAuswahl(e.pfad)}
                  onDoubleClick={() => oeffnen(e)}
                  onContextMenu={(ev) => {
                    setAuswahl(e.pfad);
                    zeigeMenue(ev, kontextPunkte(e), e.name);
                  }}
                >
                  <td className="po-browser-namezelle">
                    <button className="po-browser-name" title={wasOeffnet(e)} onKeyDown={(ev) => tasten(ev, e, i)} onFocus={() => setAuswahl(e.pfad)}>
                      <Symbol name={symbolFuer(e)} />
                      <span className="po-browser-text">{e.name}</span>
                    </button>
                    {sucht && e.ort !== ordner && (
                      <span className="muted small-text po-browser-ort" title={e.ort}>
                        {' '}
                        in{' '}
                        <button className="link" onClick={() => gehe(e.ort)}>
                          {e.ort || projekt.name}
                        </button>
                      </span>
                    )}
                  </td>
                  <td className="po-browser-datum">{datumText(e.geaendert)}</td>
                  <td className="po-browser-typ">{dateiTyp(e)}</td>
                  <td className="num">{groesseText(e)}</td>
                </tr>
              ))}
              {!zeilen.length && (
                <tr className="leer">
                  <td colSpan={4} className="muted">
                    {sucht ? 'Nichts gefunden.' : 'Dieser Ordner ist leer.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Karte>
    </Flaeche>
  );
}
