import { useEffect, useState } from 'react';
import { APP_NAMEN } from '@core/appNamen';
import { isTauri } from '@core/platform/files';
import { logger } from '@core/platform/log';
import type { ProjektordnerZugriff } from '@core/platform/projektordner';
import { projektdateiFinden, projektdateiKopf, projektdateiSchreiben, tauriProjektordner } from '@core/platform/projektordner';
import { dateiOeffnenHoeren, vorDemSchliessen } from '@core/platform/rahmen';
import { dialogOffen, eingabeAbschliessen, istEingabeZiel } from '@core/platform/eingabe';
import { LogDialog } from '@core/ui/LogDialog';
import { ProjektEinstieg, ProjektWahl } from '@core/ui/ProjektWahl';
import { aenderungenSpeichern, bestaetigen, meldung } from '@core/ui/Rueckfrage';
import { ASLV_NICHT_GESPEICHERT, aslvVerluste } from './format/aslv';
import { TitleBar } from '@core/ui/TitleBar';
import { AppLeiste } from './components/AppLeiste';
import { Flaeche } from '@core/ui/Karte';
import { Navigation } from './components/Navigation';
import { Uebersicht } from './components/Uebersicht';
import { Kostengruppen } from './components/Kostengruppen';
import { GewerkAnsicht } from './components/GewerkAnsicht';
import { RechnungenAnsicht } from './components/abrechnung/RechnungenAnsicht';
import { Eingang } from './components/abrechnung/Eingang';
import { fabrioSeiteAnmelden } from './components/Einstellungen';
import { Bautagebuch } from './components/bauleitung/Bautagebuch';
import { Protokolle } from './components/bauleitung/Protokolle';
import { Maengel } from './components/bauleitung/Maengel';
import { Notizen } from './components/bauleitung/Notizen';
import { Beteiligte } from './components/bauleitung/Beteiligte';
import { Mailverlauf } from './components/bauleitung/Mailverlauf';
import { ausstehendesSchreibenAbwarten, lvGeaendert, schreibend, useAva, type GewerkTab } from './store';
import { useEntwurf } from './components/eingaben';
import type { LvDatei } from './projekt';
import { GaebExportHost } from './components/lv/Gaeb';
import { ExcelExportHost } from './components/lv/ExcelExport';

const log = logger('app');

/** relativer Pfad einer Datei unter einem Ordner („/“ getrennt) */
function relativ(datei: string, ordner: string): string {
  const d = datei.replace(/\\/g, '/');
  const o = ordner.replace(/\\/g, '/').replace(/\/+$/, '');
  return d.toLowerCase().startsWith(`${o.toLowerCase()}/`) ? d.slice(o.length + 1) : d.split('/').pop()!;
}

/** Satz für Rückfragen bei ungespeicherten Änderungen: in FABRIO ist nur das LV „ungespeichert“ (alles andere speichert sofort) */
export const LV_UNGESPEICHERT = 'Das LV hat ungespeicherte Änderungen.';

/** ungespeicherte Änderungen am LV vorher speichern, verwerfen oder abbrechen */
export async function lvWeiter(): Promise<boolean> {
  eingabeAbschliessen();
  const { lv } = useAva.getState();
  if (!lvGeaendert(lv)) return true;
  return aenderungenSpeichern(lv!.datei.name, () => lvSpeichernMitMeldung(), LV_UNGESPEICHERT);
}

/** Ergebnis eines LV-Wechsels: geöffnet, vom Nutzer abgebrochen oder Fehlertext (Datei nicht lesbar) */
export type LvWechsel = { art: 'geoeffnet' } | { art: 'abgebrochen' } | { art: 'fehler'; text: string };

/**
 * LV-Datei eines Gewerks öffnen und zeigen – aus „Datei → LV öffnen“ und der Auswahl im LV-Kopf. Fragt bei
 * ungespeicherten Änderungen nach. `tab` ist der Tab, auf dem das Gewerk danach steht: die Auswahl im LV-Kopf bleibt
 * auf dem aktuellen Tab (z. B. Preisspiegel), „Datei → LV öffnen“ zeigt den LV-Editor.
 */
export async function lvWechseln(gewerk: string, d: LvDatei, tab: GewerkTab = 'lv'): Promise<LvWechsel> {
  const zeigen = () => useAva.getState().setAnsicht({ art: 'gewerk', gewerk, tab });
  if (d.pfad === useAva.getState().lv?.datei.pfad) {
    zeigen();
    return { art: 'geoeffnet' };
  }
  if (!(await lvWeiter())) return { art: 'abgebrochen' };
  zeigen();
  try {
    await useAva.getState().lvOeffnen(gewerk, d);
    return { art: 'geoeffnet' };
  } catch (e) {
    return { art: 'fehler', text: `${d.name}: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/**
 * LV-Datei aus dem Projektbrowser von ATLAS öffnen (Rahmen-App): Gehört sie zu einem anderen Projekt, wird erst dieses
 * geöffnet (nach Rückfrage bei ungespeicherten Änderungen am LV); dann das LV in seinem Gewerk. Liegt es in keinem
 * Gewerkeordner, sagt eine Meldung das. Liefert true, wenn das LV offen ist.
 */
export async function lvAusAtlas(ordner: string, datei: string, fs: ProjektordnerZugriff = tauriProjektordner): Promise<boolean> {
  const gleich = (a: string, b: string) => a.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() === b.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const name = datei.split('/').pop() ?? datei;
  const offen = useAva.getState().projekt;
  try {
    if (!offen || !gleich(offen.ordner, ordner)) {
      if (!(await lvWeiter())) return false;
      const oap = await projektdateiFinden(fs, ordner);
      const kopf = oap && (await projektdateiKopf(fs, ordner, oap.pfad));
      if (!oap || !kopf) {
        await meldung('LV nicht geöffnet', `Der Projektordner von „${name}“ hat keine Projektdatei (.oap). Bitte das Projekt einmal in FABRIO über die Projektübersicht öffnen.`);
        return false;
      }
      await useAva.getState().projektOeffnen({ ordner, oap: oap.pfad, name: kopf.name, meta: kopf.meta });
    }
    const gewerke = useAva.getState().projekt?.struktur?.gewerke ?? [];
    for (const g of gewerke) {
      const d = g.lvs.find((l) => l.pfad.toLowerCase() === datei.toLowerCase());
      if (!d) continue;
      const r = await lvWechseln(g.kennung, d);
      if (r.art === 'fehler') await meldung('LV ließ sich nicht öffnen', r.text);
      return r.art === 'geoeffnet';
    }
    await meldung('LV nicht geöffnet', `„${name}“ liegt in keinem Gewerkeordner des Projekts – FABRIO öffnet LV-Dateien aus den Gewerkeordnern.`);
    return false;
  } catch (e) {
    log.error('LV aus ATLAS nicht geöffnet', e);
    await meldung('LV ließ sich nicht öffnen', `„${name}“ ließ sich nicht öffnen.`, e);
    return false;
  }
}

/** ungespeicherte LV-Änderungen – auch eine begonnene Eingabe im Feld zählt bei offenem LV mit (Titelleiste, Speichern) */
export function useLvUngespeichert(): boolean {
  const lv = useAva((s) => s.lv);
  const entwurfOffen = useEntwurf((s) => s.offen);
  return lvGeaendert(lv) || (!!lv && entwurfOffen);
}

export async function lvSpeichernMitMeldung(): Promise<boolean> {
  // laufende Eingabe (Langtext, Zahl- oder Textfeld) zuerst übernehmen – sonst fehlt sie in der Datei
  eingabeAbschliessen();
  // .aslv kann manche Angaben nicht halten: vor dem Schreiben sagen, was verloren ginge
  const offen = useAva.getState().lv;
  if (offen?.format === 'aslv') {
    const verluste = aslvVerluste(offen.basis, offen.lv);
    if (
      verluste.length &&
      !(await bestaetigen(
        'Angaben gehen verloren',
        `Eine LV-Datei (.aslv) kann folgende geänderte Angaben nicht speichern: ${verluste.map((v) => ASLV_NICHT_GESPEICHERT[v]).join(', ')}. Sie fehlen nach dem nächsten Öffnen. Trotzdem speichern?`,
        'Trotzdem speichern',
      ))
    )
      return false;
  }
  try {
    return await useAva.getState().lvSpeichern();
  } catch (e) {
    log.error('LV speichern fehlgeschlagen', e);
    await meldung('Speichern fehlgeschlagen', 'Das LV ließ sich nicht speichern. Die Änderungen bleiben in der App erhalten.', e);
    return false;
  }
}

export function App() {
  const projekt = useAva((s) => s.projekt);
  const lv = useAva((s) => s.lv);
  const ansicht = useAva((s) => s.ansicht);
  const [logOffen, setLogOffen] = useState(false);
  const [projekteOffen, setProjekteOffen] = useState(() => isTauri());
  // begonnene Eingabe im Feld zählt bei offenem LV mit – sonst fragte Arkly beim Schließen nicht, solange der Cursor im
  // Feld steht, und die Eingabe ginge verloren (vorDemSchliessen übernimmt sie nur in den Speicher)
  const dirty = useLvUngespeichert();
  const name = projekt ? `${projekt.meta.projektcode ? `${projekt.meta.projektcode} ` : ''}${projekt.name}${lv ? ` – ${lv.datei.name}` : ''}` : 'Kein Projekt';

  // Seite „FABRIO“ im zentralen Einstellungsdialog
  useEffect(() => fabrioSeiteAnmelden(), []);

  // LV-Dateien aus dem Projektbrowser von ATLAS (Rahmen-App)
  useEffect(() => dateiOeffnenHoeren((ordner, datei) => void lvAusAtlas(ordner, datei).then((ok) => ok && setProjekteOffen(false))), []);

  useEffect(() => {
    // Entwicklung: erfundenes Projekt im Speicher (Adresse mit ?demo)
    if (import.meta.env.DEV && !isTauri() && new URLSearchParams(location.search).has('demo')) {
      void import('./demo').then((d) => d.demoLaden());
      return;
    }
    void useAva.getState().einstellungenLaden();
  }, []);

  useEffect(() => {
    document.title = `${dirty ? '● ' : ''}${name} – ${APP_NAMEN.ava.name}`;
  }, [name, dirty]);

  // von außen geänderte Dateien übernehmen: beim Zurückkommen ins Fenster
  useEffect(() => {
    const zurueck = () => {
      if (document.visibilityState !== 'hidden' && useAva.getState().projekt) void useAva.getState().neuLaden();
    };
    window.addEventListener('focus', zurueck);
    return () => window.removeEventListener('focus', zurueck);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === 's') {
        e.preventDefault();
        if (useAva.getState().lv) void lvSpeichernMitMeldung();
      } else if (k === 'o' && !e.shiftKey && !e.altKey) {
        // Strg+O: Projekt öffnen (wie „Öffnen …“ in den anderen Apps)
        e.preventDefault();
        if (!dialogOffen() && !useAva.getState().busy) setProjekteOffen(true);
      } else if ((istEingabeZiel(e.target) || dialogOffen()) && (k === 'z' || k === 'y')) {
        // in Eingabefeldern: Rückgängig des Felds
      } else if (k === 'z' && !e.shiftKey) {
        e.preventDefault();
        useAva.getState().lvRueckgaengig();
      } else if (k === 'y' || (k === 'z' && e.shiftKey)) {
        e.preventDefault();
        useAva.getState().lvWiederholen();
      }
      // Strg+, öffnet die zentralen Einstellungen (EinstellungenHost in der Titelleiste)
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Arkly (Schließen, Andocken, Herauslösen, Update-Neustart): laufende Eingabe übernehmen und laufendes Schreiben
  // der Projektdatei, Kostenkontrolle bzw. des LV abwarten
  // (Rückgabe false = ein Schreiben ist gescheitert; Arkly fragt dann nach, statt still zu schließen). Ungespeicherte
  // LV-Änderungen (auch eine begonnene Eingabe im Feld) meldet die TitleBar als dirty – Arkly fragt vorher
  // „Änderungen speichern?“ (onSpeichern)
  useEffect(() => vorDemSchliessen(ausstehendesSchreibenAbwarten), []);

  useEffect(() => {
    const vorEnde = (e: BeforeUnloadEvent) => {
      const { lv } = useAva.getState();
      if (lvGeaendert(lv) || (!!lv && useEntwurf.getState().offen)) e.preventDefault();
    };
    window.addEventListener('beforeunload', vorEnde);
    return () => window.removeEventListener('beforeunload', vorEnde);
  }, []);

  const inhalt = () => {
    switch (ansicht.art) {
      case 'uebersicht':
        return <Uebersicht />;
      case 'kostengruppen':
        return <Kostengruppen />;
      case 'gewerk':
        return <GewerkAnsicht key={ansicht.gewerk} gewerk={ansicht.gewerk} tab={ansicht.tab} />;
      case 'rechnungen':
        return <RechnungenAnsicht />;
      case 'eingang':
        return <Eingang />;
      case 'bautagebuch':
        return <Bautagebuch />;
      case 'protokolle':
        return <Protokolle />;
      case 'maengel':
        return <Maengel />;
      case 'notizen':
        return <Notizen />;
      case 'beteiligte':
        return <Beteiligte />;
      case 'mails':
        return <Mailverlauf />;
    }
  };

  return (
    <div className="app">
      <TitleBar
        app={APP_NAMEN.ava.name}
        name={name}
        dirty={dirty}
        ungespeichert={LV_UNGESPEICHERT}
        onOpenLog={() => setLogOffen(true)}
        onProjekte={() => setProjekteOffen(true)}
        zeichenflaeche={false}
        onSpeichern={() => lvSpeichernMitMeldung()}
      />
      <AppLeiste onProjekte={() => setProjekteOffen(true)} projektwahlOffen={projekteOffen || !projekt} />
      {projekteOffen || !projekt ? (
        isTauri() ? (
          <ProjektWahl
            app={APP_NAMEN.ava.name}
            nurOrdner
            offeneDatei={projekt ? `${projekt.ordner}/${projekt.oap}` : null}
            onGewaehlt={async (g) => {
              if (!(await lvWeiter())) return;
              try {
                await useAva.getState().projektOeffnen({ ordner: g.ordner, oap: relativ(g.datei, g.ordner), name: g.project.name, meta: g.project.meta });
                setProjekteOffen(false);
              } catch (e) {
                log.error('Projekt nicht lesbar', e);
                await meldung('Projekt ließ sich nicht öffnen', 'Der Projektordner ließ sich nicht lesen.', e);
              }
            }}
            onSchliessen={projekt ? () => setProjekteOffen(false) : undefined}
          />
        ) : (
          <ProjektEinstieg
            app="ava"
            text="Die App arbeitet mit den Projektordnern des Büros (Gewerkeordner, LV-Dateien, Kostenkontrolle, Rechnungen) und braucht dafür die Desktop-App – im Browser gibt es keinen Ordnerzugriff."
          />
        )
      ) : (
        <Flaeche className="ava-flaeche">
          <Navigation
            onStammdaten={async (meta, neuerName) => {
              try {
                await schreibend(projektdateiSchreiben(useAva.getState().fs.projektordner, projekt.ordner, projekt.oap, (roh) => ({ ...roh, name: neuerName, meta })));
                useAva.getState().setMeta(meta, neuerName);
              } catch (e) {
                await meldung('Stammdaten nicht gespeichert', 'Die Projektdatei ließ sich nicht schreiben.', e);
              }
            }}
          />
          {/* die Ansicht steht als Karte(n) auf der Fläche (docs/design.md „Fläche und Karten“) */}
          {inhalt()}
        </Flaeche>
      )}
      {logOffen && <LogDialog onClose={() => setLogOffen(false)} />}
      <GaebExportHost />
      <ExcelExportHost />
    </div>
  );
}
