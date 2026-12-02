// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MenueHost } from '@core/ui/Menue';
import { RueckfrageHost } from '@core/ui/Rueckfrage';
import { demoLaden } from './demo';
import type { SpeicherDateien } from './dateien';
import { useAva } from './store';
import { GewerkAnsicht } from './components/GewerkAnsicht';
import { useEinstellungen } from '@core/ui/Einstellungen';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLDivElement;

const warte = async (bis: () => unknown, n = 200) => {
  for (let i = 0; i < n && !bis(); i++) await act(async () => new Promise((r) => setTimeout(r, 10)));
};

const knopf = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === text);
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="LV als PDF"], [role="dialog"][aria-labelledby]');

beforeEach(async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  await demoLaden();
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

async function dialogOeffnen() {
  await act(async () => {
    root = createRoot(host);
    root.render(createElement('div', null, createElement(GewerkAnsicht, { gewerk: 'G8', tab: 'lv' }), createElement(MenueHost), createElement(RueckfrageHost)));
  });
  await warte(() => useAva.getState().lv && host.querySelector('.ava-lv-zeilen'));
  const menue = [...host.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="menu"]')].find((b) => b.textContent?.trim() === 'LV')!;
  await act(async () => menue.click());
  await warte(() => document.querySelector('[role="menu"]'));
  const punkt = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((p) => p.textContent?.trim() === 'Als PDF / Drucken …')!;
  await act(async () => punkt.click());
  await warte(() => document.querySelector('.ava-lvpdf'));
}

describe('LV als PDF (Dialog)', () => {
  it('öffnet aus dem LV-Menü, erzeugt die Vorschau und wechselt die Art', async () => {
    await dialogOeffnen();
    expect(dialog()?.textContent).toContain('LV als PDF');
    const status = () => document.querySelector('.ava-lvpdf-stand')?.textContent ?? '';
    await warte(() => /\d+ Seiten?/.test(status()));
    expect(status()).toMatch(/\d+ Seiten?/);
    expect(knopf('Langtext-LV')?.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector<HTMLSelectElement>('.ava-lvpdf-optionen select')?.value).toBe('felder');
    expect(document.body.textContent).toContain('Angaben und Unterschrift des Bieters');

    await act(async () => knopf('Kurztext-LV')!.click());
    expect(knopf('Kurztext-LV')?.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector<HTMLSelectElement>('.ava-lvpdf-optionen select')?.value).toBe('ohne');
    // Summen und Bieterangaben gehören nur zu Preisspalten bzw. Feldern
    expect(document.body.textContent).not.toContain('Summe je Abschnitt');
    expect(document.body.textContent).not.toContain('Angaben und Unterschrift des Bieters');

    await act(async () => knopf('Blankett')!.click());
    expect(document.querySelector('.ava-lvpdf-optionen select')).toBeNull();
    expect(document.body.textContent).toContain('Angaben und Unterschrift des Bieters');
  });

  it('schreibt Deckblatt-Angaben in den LV-Kopf und öffnet das PDF', async () => {
    await dialogOeffnen();
    const feld = [...document.querySelectorAll<HTMLLabelElement>('.ava-lvpdf-felder label')].find((l) => l.textContent?.startsWith('LV-Nummer'))!.querySelector('input')!;
    await act(async () => {
      feld.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(feld, '08-77');
      feld.dispatchEvent(new Event('input', { bubbles: true }));
      feld.blur();
    });
    expect(useAva.getState().lv!.lv.kopf.nummer).toBe('08-77');
    await act(async () => knopf('Kurztext-LV')!.click());
    await act(async () => knopf('Öffnen und drucken')!.click());
    const fs = useAva.getState().fs as SpeicherDateien;
    await warte(() => fs.temp.length > 0);
    const d = fs.temp[fs.temp.length - 1];
    expect(d.name).toMatch(/Kurztext-LV\.pdf$/);
    expect(new TextDecoder().decode(d.daten.slice(0, 5))).toBe('%PDF-');
    // Rückgängig nimmt die Angabe wieder zurück
    act(() => useAva.getState().lvRueckgaengig());
    expect(useAva.getState().lv!.lv.kopf.nummer).not.toBe('08-77');
  });

  it('öffnet mit dem Stil aus den Einstellungen; ein fehlendes Bild meldet der Dialog', async () => {
    useAva.setState((st) => ({ einstellungen: { ...st.einstellungen, lvDruck: { ...st.einstellungen.lvDruck, stil: 'modern' } } }));
    await dialogOeffnen();
    expect(knopf('Modern')?.getAttribute('aria-pressed')).toBe('true');
    const feld = [...document.querySelectorAll<HTMLLabelElement>('.ava-lvpdf-felder label')].find((l) => l.textContent?.startsWith('Bild'))!.querySelector('input')!;
    await act(async () => {
      feld.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(feld, '/demo/fehlt.jpg');
      feld.dispatchEvent(new Event('input', { bubbles: true }));
      feld.blur();
    });
    await warte(() => document.querySelector('.ava-lvpdf .meldung.warnung'));
    expect(document.querySelector('.ava-lvpdf .meldung.warnung')?.textContent).toContain('Bild nicht gefunden: /demo/fehlt.jpg – das PDF entsteht ohne Bild.');
    await act(async () => {
      feld.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(feld, '');
      feld.dispatchEvent(new Event('input', { bubbles: true }));
      feld.blur();
    });
    useAva.setState((st) => ({ einstellungen: { ...st.einstellungen, lvDruck: { ...st.einstellungen.lvDruck, stil: 'klassisch' } } }));
  });

  it('wechselt den Stil: „Modern“ zeigt das Feld für das Bild und erzeugt die Vorschau', async () => {
    await dialogOeffnen();
    expect(knopf('Klassisch')?.getAttribute('aria-pressed')).toBe('true');
    expect([...document.querySelectorAll('.ava-lvpdf-felder label')].some((l) => l.textContent?.startsWith('Bild'))).toBe(false);
    await act(async () => knopf('Modern')!.click());
    expect(knopf('Modern')?.getAttribute('aria-pressed')).toBe('true');
    expect([...document.querySelectorAll('.ava-lvpdf-felder label')].some((l) => l.textContent?.startsWith('Bild'))).toBe(true);
    const status = () => document.querySelector('.ava-lvpdf-stand')?.textContent ?? '';
    await warte(() => /\d+ Seiten?/.test(status()));
    expect(status()).toMatch(/\d+ Seiten?/);
    expect(document.querySelector('.ava-lvpdf-fehler')).toBeNull();
    // für die nächsten Tests wieder die Vorgabe
    await act(async () => knopf('Klassisch')!.click());
  });

  it('fehlendes Logo: Warnung, das PDF entsteht trotzdem; „Büro, Logo …“ schließt den Dialog und öffnet die Einstellungen', async () => {
    useAva.setState((st) => ({ einstellungen: { ...st.einstellungen, lvDruck: { ...st.einstellungen.lvDruck, logo: '/demo/Büro/Logo.png' } } }));
    await dialogOeffnen();
    await warte(() => document.querySelector('.ava-lvpdf .meldung.warnung'));
    expect(document.querySelector('.ava-lvpdf .meldung.warnung')?.textContent).toContain('Logo nicht gefunden: /demo/Büro/Logo.png – das PDF entsteht ohne Logo.');
    await warte(() => /\d+ Seiten?/.test(document.querySelector('.ava-lvpdf-stand')?.textContent ?? ''));
    expect(knopf('Als PDF speichern …')?.disabled).toBe(false);
    await act(async () => knopf('Büro, Logo und Bieterfelder …')!.click());
    expect(document.querySelector('.ava-lvpdf')).toBeNull();
    expect(useEinstellungen.getState()).toMatchObject({ offen: true, seite: 'ava' });
    act(() => useEinstellungen.getState().schliessen());
  });
});
