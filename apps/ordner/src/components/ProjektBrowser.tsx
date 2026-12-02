import { useEffect, useMemo, useRef, useState } from 'react';
import { dateiOeffnen, dateiZeigen } from '@core/platform/projektordner';
import { inAppOeffnen, inAppOeffnenMoeglich } from '@core/platform/rahmen';
import { logger } from '@core/platform/log';
import { Flaeche, Karte } from '@core/ui/Karte';
import { BreitenLeiste } from '@core/ui/Leiste';
import type { MenuePunkt } from '@core/ui/Menue';
import { zeigeMenue } from '@core/ui/Menue';
import { bestaetigen, meldung } from '@core/ui/Rueckfrage';
import { Symbol } from '@core/ui/Symbol';
import type { BrowserEintrag, Sortierung, Spalte, SuiteApp } from '../browser';
import { ausfuehrbar, dateiTyp, datumText, groesseText, inhalt, pfadTeile, sortieren, suchen, suiteApps, symbolFuer, unterordner } from '../browser';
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
 * Projektbrowser: den Projektordner durchsehen wie im Dateimanager – links der Ordnerbaum, rechts der Inhalt des Ordners mit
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
  const [baumFokus, setBaumFokus] = useState<string | null>(null);
  const liste = useRef<HTMLTableSectionElement>(null);
  const baumRef = useRef<HTMLUListElement>(null);

  // anderes Projekt: von vorn
  useEffect(() => {
    setOrdner('');
    setVerlauf({ zurueck: [], vor: [] });
    setAuswahl(null);
    setSuche('');
    setOffen(new Set());
    setBaumFokus(null);
  }, [projekt.pfad, projekt.name]);
  // der Ordner ist beim neuen Lesen verschwunden (umbenannt, gelöscht): zum nächsten vorhandenen darüber
  useEffect(() => {
    if (!ordner || projekt.eintraege.some((e) => e.ordner && e.pfad === ordner)) return;
    const teile = ordner.split('/');
    while (teile.length && !projekt.eintraege.some((e) => e.ordner && e.pfad === teile.join('/'))) teile.pop();
    setOrdner(teile.join('/'));
  }, [projekt.eintraege, ordner]);

  // Rückmeldungen („wird geöffnet …“, „Pfad kopiert“) verschwinden nach einigen Sekunden und beim Ordnerwechsel
  useEffect(() => {
    if (!status) return;
    const t = setTimeout(() => setStatus(null), 6000);
    return () => clearTimeout(t);
  }, [status]);
  useEffect(() => setStatus(null), [ordner]);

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
    void (async () => {
      // Programme und Skripte (etwa aus Mail-Anhängen) startet ein Doppelklick nicht ohne Rückfrage
      if (
        ausfuehrbar(e.name) &&
        !(await bestaetigen('Programm starten?', `„${e.name}“ ist ein Programm bzw. Skript und würde ausgeführt. Nur starten, wenn die Datei vertrauenswürdig ist.`, 'Starten', true))
      )
        return;
      log.info(`Mit dem Standardprogramm öffnen: ${e.pfad}`);
      setStatus(`„${e.name}“ wird geöffnet …`);
      aktionen.oeffnen(projekt.pfad, e.pfad).catch((x) => fehler('Datei ließ sich nicht öffnen', x));
    })();
  };
  const oeffnen = (e: BrowserEintrag) => (e.ordner ? gehe(e.pfad) : dateiOeffnenMit(e));
  /** im Dateimanager: Ordner öffnen bzw. die Datei in ihrem Ordner zeigen (`null` = der aktuelle Ordner) */
  const imOrdner = (e: BrowserEintrag | null) => {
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
        { text: 'Ordner öffnen', symbol: 'ordnerOffen', ...nurDesktop, aktion: () => imOrdner(e) },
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
      ...(sucht ? [{ text: 'Zum Ordner der Datei', aktion: () => gehe(e.ort) } as MenuePunkt] : []),
      { text: 'Im Ordner zeigen', symbol: 'ordnerOffen', ...nurDesktop, aktion: () => imOrdner(e) },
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
  // Alt+Links/Rechts wie im Dateimanager – überall in der Karte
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

  /** Ordnerbaum: Unterordner eines Ordners, aufklappbar – als Baum (role="tree") mit einem Tab-Stopp und Pfeiltasten */
  const hatUnterordner = (p: string) => projekt.eintraege.some((e) => e.ordner && (p ? e.pfad.startsWith(`${p}/`) : !e.pfad.includes('/')));
  const umschalten = (p: string, auf?: boolean) =>
    setOffen((o) => {
      const neu = new Set(o);
      if (auf ?? !neu.has(p)) neu.add(p);
      else neu.delete(p);
      return neu;
    });
  // der Eintrag mit dem Tab-Stopp: der zuletzt fokussierte, sonst der offene Ordner
  const fokusPfad = baumFokus !== null && (baumFokus === '' || projekt.eintraege.some((e) => e.ordner && e.pfad === baumFokus)) ? baumFokus : ordner;
  const baumTasten = (ev: React.KeyboardEvent) => {
    const el = (ev.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]');
    if (!el || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const p = el.dataset.pfad ?? '';
    const alle = [...(baumRef.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])];
    const i = alle.indexOf(el);
    const fokus = (z: HTMLElement | undefined) => {
      if (!z) return;
      z.focus();
      setBaumFokus(z.dataset.pfad ?? '');
    };
    const auf = el.getAttribute('aria-expanded') === 'true';
    const hat = el.hasAttribute('aria-expanded');
    let behandelt = true;
    if (ev.key === 'ArrowDown') fokus(alle[i + 1]);
    else if (ev.key === 'ArrowUp') fokus(alle[i - 1]);
    else if (ev.key === 'Home') fokus(alle[0]);
    else if (ev.key === 'End') fokus(alle[alle.length - 1]);
    else if (ev.key === 'ArrowRight') {
      if (hat && !auf) umschalten(p, true);
      else if (auf) fokus(alle[i + 1]);
    } else if (ev.key === 'ArrowLeft') {
      if (hat && auf && p) umschalten(p, false);
      else if (p) fokus(alle.find((z) => z.dataset.pfad === p.split('/').slice(0, -1).join('/')));
    } else if (ev.key === 'Enter' || ev.key === ' ') gehe(p);
    else behandelt = false;
    if (behandelt) {
      ev.preventDefault();
      ev.stopPropagation();
    }
  };
  const baumEintrag = (p: string, name: string, ebene: number, wurzel = false) => {
    const hat = wurzel || hatUnterordner(p);
    const auf = wurzel || offen.has(p);
    const aktiv = p === ordner && !sucht;
    return (
      <li
        key={p || '/'}
        role="treeitem"
        data-pfad={p}
        aria-level={ebene}
        aria-expanded={hat ? auf : undefined}
        aria-selected={aktiv}
        aria-label={name}
        title={p || projekt.pfad || name}
        tabIndex={p === fokusPfad ? 0 : -1}
        onFocus={(ev) => ev.target === ev.currentTarget && setBaumFokus(p)}
      >
        <div className={`po-baum-zeile${wurzel ? ' po-baum-wurzel' : ''}${aktiv ? ' aktiv' : ''}`} onClick={() => gehe(p)}>
          {hat && !wurzel ? (
            // mit der Maus klickbar; per Tastatur klappen ← und →
            <span
              className="po-baum-pfeil"
              aria-hidden
              onClick={(ev) => {
                ev.stopPropagation();
                umschalten(p);
              }}
            >
              <Symbol name={auf ? 'pfeilUnten' : 'pfeilRechts'} />
            </span>
          ) : (
            <span className="po-baum-pfeil" aria-hidden />
          )}
          <span className="po-baum-name" aria-hidden>
            <Symbol name={wurzel || p === ordner ? 'ordnerOffen' : 'ordner'} /> {name}
          </span>
        </div>
        {hat && auf && unterBaum(p, ebene + 1)}
      </li>
    );
  };
  const unterBaum = (von: string, ebene: number) => {
    const kinder = unterordner(projekt.eintraege, von);
    if (!kinder.length) return null;
    return (
      <ul className="po-baum" role="group">
        {kinder.map((p) => baumEintrag(p, p.split('/').pop() ?? p, ebene))}
      </ul>
    );
  };

  const teile = pfadTeile(projekt.name, ordner);

  return (
    <Flaeche className="po-browser-view">
      <BreitenLeiste schluessel="ordner:leiste-browser" vorgabe={280} min={200} max={480} titel="Breite des Ordnerbaums" mitteMin={480}>
        <Karte als="aside" titel="Ordner" className="po-browser-baum">
          <ul className="po-baum po-baum-baum" role="tree" aria-label={`Ordner von „${projekt.name}“`} ref={baumRef} onKeyDown={baumTasten}>
            {baumEintrag('', projekt.name, 1, true)}
          </ul>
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
                      <button className="po-pfad-teil" onClick={() => gehe(t.pfad)}>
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
              <button className="small" title="Diesen Ordner im Dateimanager öffnen" onClick={() => imOrdner(null)}>
                <Symbol name="ordnerOffen" /> Ordner öffnen
              </button>
            )}
          </div>
        }
        fuss={
          <div className="po-browser-fuss">
            {/* angesagt werden nur Zählung und Rückmeldungen – nicht jeder Schritt der Auswahl */}
            <span role="status">
              {liest ? (
                <span className="busy">Projektordner wird gelesen …</span>
              ) : (
                <>
                  {anzahl.ordner} Ordner, {anzahl.dateien} {anzahl.dateien === 1 ? 'Datei' : 'Dateien'}
                  {roh.length > MAX_TREFFER && ` – die ersten ${MAX_TREFFER} gezeigt, bitte die Suche eingrenzen`}
                </>
              )}
              {status && <span className="muted"> · {status}</span>}
            </span>
            {!liest && gewaehlt && !gewaehlt.ordner && (
              <span className="po-browser-wahl">
                {' '}
                · {gewaehlt.name}, {groesseText(gewaehlt)}
              </span>
            )}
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
