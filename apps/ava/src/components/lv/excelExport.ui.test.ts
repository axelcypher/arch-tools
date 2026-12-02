// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { xlsxLesen } from '@core/dokumente/xlsx';
import { demoLaden } from '../../demo';
import { useAva } from '../../store';
import { gewerteteBieter } from '../../lv/rechnen';
import { ExcelExportHost, useExcelExport } from './ExcelExport';

const gespeichert = vi.hoisted(() => [] as { defaultName: string; data: Uint8Array; extension: string }[]);
vi.mock('@core/platform/files', async (orig) => ({
  ...(await orig<object>()),
  saveBinaryFile: vi.fn(async (o: { defaultName: string; data: Uint8Array; extension: string }) => {
    gespeichert.push(o);
    return true;
  }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
const warte = async (bis: () => unknown, n = 40) => {
  for (let i = 0; i < n && !bis(); i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
};
const dialog = () => document.querySelector<HTMLElement>('.modal');
const preisspiegel = () => [...dialog()!.querySelectorAll<HTMLInputElement>('input[type=checkbox]')].find((c) => c.closest('label')?.textContent?.includes('Preisspiegel'))!;

beforeEach(async () => {
  gespeichert.length = 0;
  await demoLaden();
  await warte(() => useAva.getState().projekt);
  const p = useAva.getState().projekt!;
  const g = p.struktur!.gewerke.find((x) => x.kennung === 'G8')!;
  await act(() => useAva.getState().lvOeffnen('G8', g.lvs[0]));
  const host = document.createElement('div');
  document.body.appendChild(host);
  await act(() => {
    root = createRoot(host);
    root.render(createElement(ExcelExportHost));
  });
});

afterEach(() => {
  useExcelExport.setState({ fuer: null });
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('Excel-Export-Dialog', () => {
  it('Preise des gewählten Bieters, Preisspiegel als zweites Blatt; Datei neben dem LV, Dialog schließt', async () => {
    const lv = useAva.getState().lv!.lv;
    const bieter = gewerteteBieter(lv);
    expect(bieter.length).toBeGreaterThan(0);
    await act(() => useExcelExport.getState().oeffnen());
    expect(dialog()!.textContent).toContain('Excel-Export');
    const auswahl = dialog()!.querySelector('select')!;
    expect([...auswahl.options].map((o) => Number(o.value))).toEqual(lv.bieter.map((b) => b.id));
    expect(preisspiegel().checked).toBe(true);
    expect(preisspiegel().disabled).toBe(false);
    // Bieter wählen
    const id = bieter[0];
    await act(() => {
      auswahl.value = String(id);
      auswahl.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await act(async () => dialog()!.querySelector('form')!.requestSubmit());
    await warte(() => gespeichert.length);
    expect(gespeichert).toHaveLength(1);
    expect(gespeichert[0].defaultName).toBe(useAva.getState().lv!.datei.name.replace(/\.aslv$/i, '.xlsx'));
    expect(gespeichert[0].extension).toBe('xlsx');
    const m = xlsxLesen(gespeichert[0].data);
    const name = lv.bieter.find((b) => b.id === id)!.name;
    expect(m.blaetter.map((b) => b.name)).toEqual([`LV ${name}`.slice(0, 31), 'Preisspiegel']);
    await warte(() => !dialog());
    expect(dialog()).toBeNull();
  });

  it('ohne Angebote von Bietern: Preisspiegel gesperrt, mit sichtbarem Grund; nur das LV-Blatt', async () => {
    const o = useAva.getState().lv!;
    act(() => useAva.setState({ lv: { ...o, lv: { ...o.lv, auftrag: null, bieter: o.lv.bieter.filter((b) => b.id === 0) } } }));
    await act(() => useExcelExport.getState().oeffnen());
    expect(preisspiegel().disabled).toBe(true);
    expect(preisspiegel().checked).toBe(false);
    const grund = document.getElementById(preisspiegel().getAttribute('aria-describedby')!)!;
    expect(grund.textContent).toContain('Erst mit Angeboten von Bietern.');
    await act(async () => dialog()!.querySelector('form')!.requestSubmit());
    await warte(() => gespeichert.length);
    expect(xlsxLesen(gespeichert[0].data).blaetter.map((b) => b.name)).toEqual(['LV']);
  });

  it('LV gewechselt: der Dialog schließt', async () => {
    await act(() => useExcelExport.getState().oeffnen());
    expect(dialog()).not.toBeNull();
    act(() => useAva.getState().lvSchliessen());
    await warte(() => !useExcelExport.getState().fuer);
    expect(useExcelExport.getState().fuer).toBeNull();
    expect(dialog()).toBeNull();
  });
});
