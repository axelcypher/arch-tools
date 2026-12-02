// @vitest-environment happy-dom
import { act, createElement, Fragment } from 'react';
import { createRoot } from 'react-dom/client';
import { strToU8 } from 'fflate';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeArchive } from '../archive';
import { createProject } from '../model';
import { zuletztLesen } from '../platform/konfig';
import type { ProjektordnerZugriff } from '../platform/projektordner';
import { DATEI_OEFFNEN, inAppOeffnen } from '../platform/rahmen';
import { useProjektdateiAusAtlas } from './dateiAusAtlas';
import type { GewaehltesProjekt } from './ProjektWahl';
import { RueckfrageHost } from './Rueckfrage';

/**
 * Datei aus dem Projektbrowser von ATLAS öffnen: ATLAS schickt über den Rahmen, die App (hier im herausgelösten
 * Fenster) liest die Projektdatei und übernimmt sie; „Zuletzt geöffnet“ erst nach der Übernahme.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const opener = { postMessage: vi.fn() };
let root: ReturnType<typeof createRoot> | null = null;
beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/?rahmen=fenster&app=grz');
  Object.defineProperty(window, 'opener', { value: opener, configurable: true });
  opener.postMessage.mockClear();
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
  Object.defineProperty(window, 'opener', { value: null, configurable: true });
  window.history.replaceState(null, '', '/');
});

const warten = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));
const vomRahmenSenden = (data: object) => act(() => void window.dispatchEvent(new MessageEvent('message', { data, origin: window.location.origin, source: opener as unknown as Window })));

function aufbauen(dateien: Record<string, Uint8Array>, onGewaehlt: (g: GewaehltesProjekt) => boolean | Promise<boolean>) {
  const fs = { liesMitStand: async (r: string, p: string) => (dateien[`${r}/${p}`] ? { daten: dateien[`${r}/${p}`], stand: { groesse: 1, geaendert: 1 } } : null) } as unknown as ProjektordnerZugriff;
  function Probe() {
    useProjektdateiAusAtlas('TERRIO', onGewaehlt, fs);
    return null;
  }
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => {
    root = createRoot(host);
    root.render(createElement(Fragment, null, createElement(Probe), createElement(RueckfrageHost)));
  });
}

const zuletzt = async () => (await zuletztLesen()).map((e) => e.pfad).join('|');

describe('Projektdatei aus ATLAS öffnen', () => {
  it('ATLAS schickt über den Rahmen: Ziel-App, Projektordner und Datei', () => {
    window.history.replaceState(null, '', '/?rahmen=fenster&app=ordner');
    inAppOeffnen('grz', 'P:/Projekte/2026-014 EFH', '03 Berechnungen/Flächen/2026-014 EFH.oap');
    expect(opener.postMessage).toHaveBeenCalledWith(
      { typ: DATEI_OEFFNEN, an: 'grz', ordner: 'P:/Projekte/2026-014 EFH', datei: '03 Berechnungen/Flächen/2026-014 EFH.oap', app: 'ordner' },
      window.location.origin,
    );
  });

  it('liest die Projektdatei und übernimmt sie – „Zuletzt geöffnet“ erst danach; Nachrichten an andere Apps zählen nicht', async () => {
    const p = createProject('EFH Musterweg');
    const gewaehlt: GewaehltesProjekt[] = [];
    aufbauen({ 'P:/Projekte/2026-014 EFH/Flächen/EFH.oap': writeArchive(p) }, (g) => (gewaehlt.push(g), true));
    vomRahmenSenden({ typ: DATEI_OEFFNEN, an: 'kosten', ordner: 'P:/Projekte/2026-014 EFH', datei: 'Flächen/EFH.oap' });
    await warten();
    expect(gewaehlt).toEqual([]);
    vomRahmenSenden({ typ: DATEI_OEFFNEN, an: 'grz', ordner: 'P:/Projekte/2026-014 EFH', datei: 'Flächen/EFH.oap' });
    await warten();
    await warten();
    expect(gewaehlt).toHaveLength(1);
    expect(gewaehlt[0]).toMatchObject({ ordner: 'P:/Projekte/2026-014 EFH', neu: false });
    expect(gewaehlt[0].datei.replace(/\\/g, '/')).toBe('P:/Projekte/2026-014 EFH/Flächen/EFH.oap');
    expect(gewaehlt[0].project.name).toBe('EFH Musterweg');
    await warten();
    expect(await zuletzt()).toContain('2026-014 EFH');
  });

  it('abgebrochen (ungespeicherte Änderungen behalten): nicht unter „Zuletzt geöffnet“', async () => {
    aufbauen({ 'P:/Projekte/2026-014 EFH/a.oap': writeArchive(createProject('X')) }, () => false);
    vomRahmenSenden({ typ: DATEI_OEFFNEN, an: 'grz', ordner: 'P:/Projekte/2026-014 EFH', datei: 'a.oap' });
    await warten();
    await warten();
    expect(await zuletzt()).not.toContain('2026-014 EFH');
  });

  it('unlesbare Datei: Meldung, das offene Projekt bleibt', async () => {
    const onGewaehlt = vi.fn(() => true);
    aufbauen({ 'P:/Projekte/2026-014 EFH/kaputt.oap': strToU8('kein Archiv') }, onGewaehlt);
    vomRahmenSenden({ typ: DATEI_OEFFNEN, an: 'grz', ordner: 'P:/Projekte/2026-014 EFH', datei: 'kaputt.oap' });
    for (let i = 0; i < 4; i++) await warten();
    expect(onGewaehlt).not.toHaveBeenCalled();
    expect(document.querySelector('.modal.rf')?.textContent).toContain('Das offene Projekt bleibt unverändert.');
  });
});
