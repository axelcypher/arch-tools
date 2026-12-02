import { einstellungenPunkt } from '@core/ui/Einstellungen';
import { MenueKnopf, type MenuePunkt } from '@core/ui/Menue';
import { meldung } from '@core/ui/Rueckfrage';
import { Symbol } from '@core/ui/Symbol';
import { Werkzeugleiste } from '@core/ui/Werkzeugleiste';
import { gewerkZweistellig } from '../abrechnung/gewerk';
import { lvGeaendert, useAva } from '../store';
import { lvSpeichernMitMeldung, lvWeiter } from '../App';
import { useEntwurf } from './eingaben';
import { useGaebExport } from './lv/Gaeb';

/**
 * Werkzeugleiste der App unter der Titelleiste – wie in allen Apps (docs/design.md „Kopf- und Werkzeugleisten“): links
 * „Datei“ (Projekt öffnen, LV öffnen, Aktualisieren, Exportieren, Einstellungen) und „Speichern“ für das offene LV.
 */
export function AppLeiste({ onProjekte }: { onProjekte: () => void }) {
  const lv = useAva((s) => s.lv);
  const ansicht = useAva((s) => s.ansicht);
  const projekt = useAva((s) => s.projekt);
  const entwurf = useEntwurf((s) => s.offen);
  const geaendert = lvGeaendert(lv) || (!!lv && entwurf);
  const gewerk = ansicht.art === 'gewerk' ? ansicht.gewerk : null;
  const g = gewerk ? projekt?.struktur?.gewerke.find((x) => x.kennung === gewerk) : undefined;

  /** LV-Datei des gewählten Gewerks öffnen – wie die Auswahl im LV-Kopf (fragt bei ungespeicherten Änderungen) */
  const lvOeffnen = async (pfad: string) => {
    const d = g?.lvs.find((l) => l.pfad === pfad);
    if (!gewerk || !d || d.pfad === lv?.datei.pfad || !(await lvWeiter())) return;
    useAva.getState().setAnsicht({ art: 'gewerk', gewerk, tab: 'lv' });
    try {
      await useAva.getState().lvOeffnen(gewerk, d);
    } catch (e) {
      await meldung('LV ließ sich nicht öffnen', d.name, e);
    }
  };

  const dateiPunkte = (): MenuePunkt[] => [
    { text: 'Projekt öffnen …', symbol: 'ordnerOffen', titel: 'Anderes Projekt wählen (fragt bei ungespeicherten Änderungen nach)', aktion: onProjekte },
    {
      text: 'LV öffnen',
      symbol: 'datei',
      deaktiviert: !g?.lvs.length,
      hinweis: !gewerk ? 'Erst ein Gewerk wählen' : !g?.lvs.length ? 'Kein LV im Gewerk' : undefined,
      titel: gewerk ? `LV-Dateien von ${gewerkZweistellig(gewerk)}` : undefined,
      unter: (g?.lvs ?? []).map((l) => ({
        text: `${l.name}${l.archiv ? ' (Archiv)' : ''}`,
        titel: l.pfad,
        gewaehlt: l.pfad === lv?.datei.pfad,
        aktion: () => void lvOeffnen(l.pfad),
      })),
    },
    {
      text: 'Aktualisieren',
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
      hinweis: lv ? undefined : 'Erst ein LV öffnen',
      unter: [
        {
          text: 'GAEB DA XML …',
          symbol: 'export',
          titel: 'Das offene LV als GAEB DA XML für die Bieter bzw. andere AVA-Software (X81, X83, X84, X86)',
          aktion: () => useGaebExport.getState().oeffnen(),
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
              title={!lv ? 'Erst ein LV öffnen – alles andere speichert FABRIO beim Verlassen des Felds' : `LV speichern (Strg+S)${geaendert ? ' – ungespeicherte Änderungen' : ' – keine Änderungen'}`}
            >
              <Symbol name="speichern" /> Speichern
            </button>
          ),
        },
      ]}
    />
  );
}
