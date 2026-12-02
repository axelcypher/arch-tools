import { einstellungenPunkt } from '@core/ui/Einstellungen';
import { MenueKnopf, type MenuePunkt } from '@core/ui/Menue';
import { meldung } from '@core/ui/Rueckfrage';
import { Symbol } from '@core/ui/Symbol';
import { Werkzeugleiste } from '@core/ui/Werkzeugleiste';
import { alleGewerke } from '../abrechnung/aggregat';
import { gewerkZweistellig } from '../abrechnung/gewerk';
import { gewerkOrdner, useAva } from '../store';
import { lvSpeichernMitMeldung, lvWechseln, useLvUngespeichert } from '../App';
import type { LvDatei } from '../projekt';
import { useGaebExport } from './lv/Gaeb';
import { useExcelExport } from './lv/ExcelExport';

/**
 * Werkzeugleiste der App unter der Titelleiste – wie in allen Apps (docs/design.md „Kopf- und Werkzeugleisten“): links
 * „Datei“ (Projekt öffnen, LV öffnen, Aktualisieren, Exportieren, Einstellungen) und „Speichern“ für das offene LV,
 * dahinter die Laufanzeige. Steht auch während der Projektwahl (Punkte ohne Projekt gesperrt, mit Grund).
 * `projektwahlOffen`: die Projektwahl liegt über der App – dort öffnet „LV öffnen“ nichts Sichtbares und ist gesperrt.
 */
export function AppLeiste({ onProjekte, projektwahlOffen = false }: { onProjekte: () => void; projektwahlOffen?: boolean }) {
  const lv = useAva((s) => s.lv);
  const ansicht = useAva((s) => s.ansicht);
  const projekt = useAva((s) => s.projekt);
  const busy = useAva((s) => s.busy);
  const geaendert = useLvUngespeichert();
  const gewerk = ansicht.art === 'gewerk' ? ansicht.gewerk : null;
  const g = gewerk ? gewerkOrdner(projekt, gewerk) : null;

  /** LV-Datei öffnen – derselbe Ablauf wie die Auswahl im LV-Kopf (fragt bei ungespeicherten Änderungen) */
  const lvOeffnen = async (kennung: string, d: LvDatei) => {
    const r = await lvWechseln(kennung, d);
    if (r.art === 'fehler') await meldung('LV ließ sich nicht öffnen', r.text);
  };
  const dateiPunkt = (kennung: string, l: LvDatei): MenuePunkt => ({
    text: `${l.name}${l.archiv ? ' (Archiv)' : ''}`,
    symbol: 'datei',
    titel: l.pfad,
    gewaehlt: l.pfad === lv?.datei.pfad,
    aktion: () => void lvOeffnen(kennung, l),
  });
  /** im Gewerk dessen LV-Dateien, sonst je Gewerk ein Untermenü */
  const lvPunkte = (): MenuePunkt[] => {
    if (!projekt) return [];
    if (gewerk) return (g?.lvs ?? []).map((l) => dateiPunkt(gewerk, l));
    return alleGewerke(projekt.kk?.kk ?? null, projekt.struktur?.gewerke ?? [], projekt.ava.rechnungen)
      .map((k) => gewerkOrdner(projekt, k))
      .filter((x): x is NonNullable<typeof x> => !!x?.lvs.length)
      .map((x) => ({ text: `${gewerkZweistellig(x.kennung)} ${x.name}`.trim(), unter: x.lvs.map((l) => dateiPunkt(x.kennung, l)) }));
  };
  const ohneProjekt = projekt ? undefined : 'Erst ein Projekt öffnen';
  const laeuft = busy ? 'läuft gerade' : undefined;

  const dateiPunkte = (): MenuePunkt[] => [
    {
      text: 'Projekt öffnen …',
      symbol: 'ordnerOffen',
      tasten: 'Strg+O',
      deaktiviert: !!busy,
      hinweis: laeuft,
      titel: 'Anderes Projekt wählen (fragt bei ungespeicherten Änderungen nach)',
      aktion: onProjekte,
    },
    (() => {
      const unter = lvPunkte();
      return {
        text: 'LV öffnen',
        symbol: 'datei',
        deaktiviert: !unter.length || projektwahlOffen,
        hinweis: ohneProjekt ?? (projektwahlOffen ? 'Erst die Projektwahl schließen' : unter.length ? undefined : gewerk ? 'Kein LV im Gewerk' : 'Keine LV-Dateien'),
        titel: gewerk ? `LV-Dateien von ${gewerkZweistellig(gewerk)}` : 'LV-Dateien je Gewerk',
        unter,
      } satisfies MenuePunkt;
    })(),
    {
      text: 'Aktualisieren',
      deaktiviert: !projekt,
      hinweis: ohneProjekt,
      symbol: 'neuLaden',
      titel: 'Ordner, Kostenkontrolle und Projektdatei neu einlesen (geschieht auch automatisch, wenn das Fenster wieder in den Vordergrund kommt)',
      aktion: () => void useAva.getState().neuLaden(),
    },
    { trenner: true },
    // jede Ausgabe in eine Datei steht hier, auch wenn sie zugleich im LV-Menü steht (design.md „Doppelte Einstiege vermeiden“)
    {
      text: 'Exportieren',
      symbol: 'export',
      // wie ATLAS und RECTIO: gesperrt ist der Punkt selbst, der Grund steht gleich daneben
      deaktiviert: !lv,
      hinweis: ohneProjekt ?? (lv ? undefined : 'Erst ein LV öffnen'),
      unter: [
        {
          text: 'GAEB …',
          symbol: 'export',
          titel: 'Das offene LV als GAEB DA XML oder GAEB 90 für die Bieter bzw. andere AVA-Software (X81–X86, D81–D86)',
          aktion: () => useGaebExport.getState().oeffnen(),
        },
        {
          text: 'Excel …',
          symbol: 'export',
          titel: 'Das offene LV mit Preisen und Preisspiegel als Excel-Mappe (.xlsx)',
          aktion: () => useExcelExport.getState().oeffnen(),
        },
      ],
    },
    { trenner: true },
    einstellungenPunkt(),
  ];

  return (
    <Werkzeugleiste
      name="Werkzeugleiste"
      teile={[
        { id: 'datei', inhalt: <MenueKnopf punkte={dateiPunkte}>Datei</MenueKnopf> },
        {
          id: 'speichern',
          gruppe: true,
          inhalt: (
            // ungespeicherte Änderungen als Punkt in der Ecke – ändert die Breite der Leiste nicht
            <button
              className={geaendert ? 'ungespeichert' : undefined}
              aria-label={geaendert ? 'Speichern – ungespeicherte Änderungen' : 'Speichern'}
              onClick={() => void lvSpeichernMitMeldung()}
              disabled={!lv}
              title={!lv ? 'Erst ein LV öffnen – alles andere speichert FABRIO beim Verlassen des Felds' : `LV speichern (Strg+S)${geaendert ? ' – ungespeicherte Änderungen' : ''}`}
            >
              <Symbol name="speichern" /> Speichern
            </button>
          ),
        },
        ...(busy
          ? [
              {
                id: 'busy',
                kuerzbar: true,
                inhalt: (
                  <span className="busy" title={busy}>
                    {busy}
                  </span>
                ),
              },
            ]
          : []),
      ]}
    />
  );
}
