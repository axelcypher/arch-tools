import { useEffect, useRef } from 'react';
import { readProjectFile } from '../archive';
import { zuletztMerken } from '../platform/konfig';
import { logger } from '../platform/log';
import type { ProjektordnerZugriff } from '../platform/projektordner';
import { tauriProjektordner, verbinde } from '../platform/projektordner';
import { dateiOeffnenHoeren } from '../platform/rahmen';
import type { GewaehltesProjekt } from './ProjektWahl';
import { oeffnenFehlgeschlagen } from './Rueckfrage';

const log = logger('atlas-datei');

/**
 * Projektdatei (.oap) aus dem Projektbrowser von ATLAS öffnen (nur in der Rahmen-App Arkly): ATLAS schickt Projektordner
 * und Pfad über den Rahmen, die App liest die Datei und übernimmt sie wie aus ihrer Projektübersicht (`onGewaehlt`,
 * das selbst nach ungespeicherten Änderungen fragt und `false` liefert, wenn abgebrochen). Ist die Datei nicht lesbar,
 * meldet es das und das offene Projekt bleibt. `app` ist der Name für „Zuletzt geöffnet“ – gemerkt erst nach der Übernahme.
 */
export function useProjektdateiAusAtlas(app: string, onGewaehlt: (g: GewaehltesProjekt) => boolean | void | Promise<boolean | void>, fs: ProjektordnerZugriff = tauriProjektordner): void {
  const aktuell = useRef(onGewaehlt);
  aktuell.current = onGewaehlt;
  useEffect(
    () =>
      dateiOeffnenHoeren((ordner, datei) => {
        void (async () => {
          const voll = verbinde(ordner, datei);
          try {
            const r = await fs.liesMitStand(ordner, datei);
            if (!r) throw new Error(`${datei}: nicht gefunden`);
            const project = readProjectFile(r.daten);
            log.info(`Projektdatei aus ATLAS: ${voll}`);
            if ((await aktuell.current({ project, datei: voll, ordner, neu: false })) === false) return;
            void zuletztMerken(ordner, app).catch(() => undefined);
          } catch (e) {
            await oeffnenFehlgeschlagen(e, voll, 'Das offene Projekt bleibt unverändert.');
          }
        })();
      }),
    [app, fs],
  );
}
