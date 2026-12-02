// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { demoLaden } from './demo';
import { useAva } from './store';
import type { SpeicherDateien } from './dateien';
import { projektdateiAendern } from '@core/projektdatei';
import type { LvElement } from './lv/modell';
import { positionen } from './lv/modell';
import { Kostengruppen } from './components/Kostengruppen';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLDivElement;

const warte = async (bis: () => unknown, n = 80) => {
  for (let i = 0; i < n && !bis(); i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
};

const zeigen = async () => {
  await act(() => {
    root = createRoot(host);
    root.render(createElement(Kostengruppen));
  });
  await warte(() => host.querySelector('.ava-kostengruppen-tabelle'));
};
const fs = () => useAva.getState().fs as SpeicherDateien;
const ordner = () => useAva.getState().projekt!.ordner;

beforeEach(async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  await demoLaden();
  await warte(() => useAva.getState().projekt?.struktur);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('Kosten nach DIN 276', () => {
  it('liest alle aktuellen LV, gliedert nach Kostengruppen und nennt die Grundlagen', async () => {
    await zeigen();
    // ohne festgehaltenen Stand: Hinweis, keine Vergleichsspalten
    expect(host.querySelector('.meldung')!.textContent).toContain('Stand festhalten');
    expect(host.querySelector('thead')!.textContent).not.toContain('Abw.');
    const lvs = useAva.getState().projekt!.struktur!.gewerke.flatMap((g) => g.lvs.filter((l) => !l.archiv));
    expect(host.querySelector('summary')!.textContent).toContain(`${lvs.length} LV-Datei`);
    const zeilen = [...host.querySelectorAll('.ava-kostengruppen-tabelle tbody tr')];
    expect(zeilen.length).toBeGreaterThan(0);
    expect(host.querySelector('.ava-kostengruppen-tabelle tfoot')!.textContent).toContain('Summe');
    // Gliederungstiefe umschalten: die 1. Ebene zeigt weniger Zeilen
    const zweite = zeilen.length;
    await act(() => [...host.querySelectorAll<HTMLButtonElement>('.segment button')].find((b) => b.textContent === '1. Ebene')!.click());
    expect(host.querySelectorAll('.ava-kostengruppen-tabelle tbody tr').length).toBeLessThanOrEqual(zweite);
  });

  it('vergleicht mit dem festgehaltenen Stand aus der Projektdatei, auch brutto', async () => {
    const p = useAva.getState().projekt!;
    const oap = (await fs().lies(p.ordner, p.oap))!.daten;
    const stand = {
      id: 'k1',
      datum: '2026-03-01',
      stufe: 'berechnung',
      bemerkung: '',
      mengen: {},
      summen: { '300': [0, 20000, 0], '700': [0, 4000, 0] },
      gesamtNetto: [0, 24000, 0],
      gesamtBrutto: [0, 28560, 0],
    };
    fs().setze(p.ordner, p.oap, projektdateiAendern(oap, (roh) => ({ ...roh, kosten: { staende: [stand] } }))!);
    await zeigen();
    expect(host.querySelector<HTMLSelectElement>('select[aria-label="Vergleichsgrundlage"]')!.value).toBe('k1');
    expect(host.querySelector('thead')!.textContent).toContain('Kostenberechnung');
    const fuss = () => host.querySelector('.ava-lv-fuss')!.textContent!;
    expect(fuss()).toContain('Kostenberechnung 24.000,00 €');
    // KG 700 ohne LV: aus dem Stand fortgeschrieben, ohne Abweichung
    const z700 = [...host.querySelectorAll('tbody tr')].find((tr) => tr.querySelector('.ava-kg')?.textContent === '700')!;
    expect(z700.textContent).toContain('kein LV');
    expect(z700.querySelectorAll('td')[7].textContent).toBe('');
    await act(() => host.querySelector<HTMLInputElement>('label.toggle input')!.click());
    expect(fuss()).toContain('brutto');
    expect(fuss()).toContain('Kostenberechnung 28.560,00 €');
  });

  it('meldet nicht lesbare LV und rechnet mit ungespeicherten Änderungen des offenen LV', async () => {
    const g = useAva.getState().projekt!.struktur!.gewerke.find((x) => x.lvs.some((l) => !l.archiv))!;
    const datei = g.lvs.find((l) => !l.archiv)!;
    await act(() => useAva.getState().lvOeffnen(g.kennung, datei));
    await warte(() => useAva.getState().lv);
    const id = positionen(useAva.getState().lv!.lv)[0].pos.id;
    await act(() => useAva.getState().lvAendern((l) => ({ ...l, elemente: kgSetzen(l.elemente, id) })));
    await zeigen();
    await warte(() => [...host.querySelectorAll('.ava-kg')].some((td) => td.textContent === '810'));
    expect([...host.querySelectorAll('.ava-kg')].some((td) => td.textContent === '810')).toBe(true);

    act(() => root?.unmount());
    await act(() => useAva.setState({ lv: null }));
    fs().setze(ordner(), datei.pfad, new Uint8Array([1, 2, 3]));
    await zeigen();
    expect(host.querySelector('.meldung.warnung')!.textContent).toContain('Nicht gelesen');
  });
});

const kgSetzen = (liste: LvElement[], id: string): LvElement[] =>
  liste.map((e) => (e.art === 'abschnitt' ? { ...e, kinder: kgSetzen(e.kinder, id) } : e.id === id ? { ...e, kostengruppe: '812' } : e));
