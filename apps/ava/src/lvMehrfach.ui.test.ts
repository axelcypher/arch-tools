// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MenueHost } from '@core/ui/Menue';
import { RueckfrageHost } from '@core/ui/Rueckfrage';
import { demoLaden } from './demo';
import { useAva } from './store';
import { useLvAblage } from './lv/ablage';
import { positionen } from './lv/modell';
import { GewerkAnsicht } from './components/GewerkAnsicht';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLDivElement;

const warte = async (bis: () => unknown, n = 40) => {
  for (let i = 0; i < n && !bis(); i++) await act(async () => new Promise((r) => setTimeout(r, 5)));
};
const tippe = (el: HTMLInputElement, wert: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, wert);
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const lv = () => useAva.getState().lv!.lv;
const pos = () => positionen(lv()).map((p) => p.pos);
/** Positionen im Abschnitt 02 (Fenster) – ohne Abschnittszeile dazwischen */
const fenster = () =>
  positionen(lv())
    .filter((p) => p.pfad[0]?.oz === '02')
    .map((p) => p.pos);
const tabelle = () => host.querySelector<HTMLElement>('.ava-lv-tabelle')!;
const zeile = (id: string) => host.querySelector<HTMLElement>(`tr[data-id="${id}"]`)!;
const gewaehlt = () => [...host.querySelectorAll<HTMLElement>('.ava-lv-zeilen tr.selected')].map((z) => z.dataset.id);
const klick = (el: Element, mehr: MouseEventInit = {}) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...mehr })));
const taste = (key: string, mehr: KeyboardEventInit = {}) => act(() => void tabelle().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mehr })));
const dialogKnopf = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent?.trim().startsWith(text));

beforeEach(async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  await demoLaden();
  await act(() => {
    root = createRoot(host);
    root.render(createElement('div', null, createElement(GewerkAnsicht, { gewerk: 'G8', tab: 'lv' }), createElement(MenueHost), createElement(RueckfrageHost)));
  });
  await warte(() => useAva.getState().lv && host.querySelector('.ava-lv-zeilen'));
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  useLvAblage.setState({ elemente: [] });
  document.body.innerHTML = '';
});

describe('Mehrfachauswahl in der LV-Liste', () => {
  it('Umschalt+Klick wählt den Bereich, Strg+Klick nimmt dazu und weg, Esc wählt nur die letzte Zeile; das Panel zeigt die Anzahl', async () => {
    const [a, b, c, d] = fenster();
    await klick(zeile(a.id));
    await klick(zeile(c.id), { shiftKey: true });
    expect(gewaehlt()).toEqual([a.id, b.id, c.id]);
    expect(host.querySelector('.ava-panel .marke')!.textContent).toBe('3 gewählt');
    await klick(zeile(b.id), { ctrlKey: true });
    expect(gewaehlt()).toEqual([a.id, c.id]);
    await klick(zeile(d.id), { ctrlKey: true });
    expect(gewaehlt()).toEqual([a.id, c.id, d.id]);
    await taste('Escape');
    expect(gewaehlt()).toEqual([d.id]);
    // Umschalt+↑ erweitert vom Anker aus
    await taste('ArrowUp', { shiftKey: true });
    await taste('ArrowUp', { shiftKey: true });
    expect(gewaehlt()).toHaveLength(3);
    expect(gewaehlt()).toContain(d.id);
  });

  it('Kostengruppe und Art im Panel gelten für alle gewählten Positionen – ein Schritt im Verlauf', async () => {
    const [a, b] = pos();
    await klick(zeile(a.id));
    await klick(zeile(b.id), { shiftKey: true });
    const kg = host.querySelector<HTMLInputElement>('.ava-panel input')!;
    await act(async () => {
      kg.focus();
      tippe(kg, '344');
    });
    await act(async () => kg.blur());
    expect(
      pos()
        .slice(0, 2)
        .map((p) => p.kostengruppe),
    ).toEqual(['344', '344']);
    act(() => useAva.getState().lvRueckgaengig());
    expect(
      pos()
        .slice(0, 2)
        .map((p) => p.kostengruppe),
    ).toEqual([a.kostengruppe, b.kostengruppe]);
  });

  it('Strg+C und Strg+V kopieren mehrere Positionen; Entf entfernt alle gewählten nach Rückfrage; Strg+A wählt alle', async () => {
    const vorher = pos().length;
    const [a, b] = fenster();
    await klick(zeile(a.id));
    await klick(zeile(b.id), { shiftKey: true });
    await taste('c', { ctrlKey: true });
    expect(useLvAblage.getState().elemente.map((e) => e.id)).toEqual([a.id, b.id]);
    await taste('v', { ctrlKey: true });
    expect(pos().length).toBe(vorher + 2);
    // die eingefügten Kopien sind gewählt und stehen hinter der zuletzt gewählten Position
    expect(gewaehlt()).toHaveLength(2);
    expect(
      fenster()
        .map((p) => p.kurztext)
        .slice(0, 4),
    ).toEqual([a.kurztext, b.kurztext, a.kurztext, b.kurztext]);
    await taste('Delete');
    await warte(() => dialogKnopf('Entfernen'));
    await act(async () => dialogKnopf('Entfernen')!.click());
    await warte(() => pos().length === vorher);
    expect(pos().length).toBe(vorher);
    await taste('a', { ctrlKey: true });
    expect(gewaehlt().length).toBe(host.querySelectorAll('.ava-lv-zeilen tbody tr[data-id]').length);
  });
});

describe('Mehrfachauswahl: Randfälle', () => {
  it('nach Rückgängig zeigen Tabelle und Panel nur, was es noch gibt', async () => {
    const [a] = fenster();
    await klick(zeile(a.id));
    await taste('d', { ctrlKey: true });
    await taste('d', { ctrlKey: true });
    // die beiden Kopien gewählt, dann zweimal rückgängig – Kopien weg
    const kopie = useAva.getState().auswahl!;
    await klick(zeile(a.id), { ctrlKey: true });
    expect(gewaehlt()).toHaveLength(2);
    act(() => useAva.getState().lvRueckgaengig());
    act(() => useAva.getState().lvRueckgaengig());
    expect(host.querySelector(`tr[data-id="${kopie}"]`)).toBeNull();
    expect(gewaehlt()).toEqual([a.id]);
    expect(host.querySelector('.ava-panel .marke')!.textContent).toBe('Position');
  });

  it('gemischte Ablage (Abschnitt und Hinweis): der Hinweis kommt hinter die Abschnittskopie, nicht hinein', async () => {
    const abschnitt01 = lv().elemente.find((e) => e.art === 'abschnitt')!;
    const hinweis = [...host.querySelectorAll<HTMLElement>('tr.ava-z-hinweis')].find((z) => !z.classList.contains('ava-z-vorbemerkung'))!;
    await klick(zeile(abschnitt01.id));
    await klick(hinweis, { ctrlKey: true });
    await taste('c', { ctrlKey: true });
    expect(useLvAblage.getState().elemente.map((e) => e.art)).toEqual(['abschnitt', 'hinweis']);
    const vb = lv().elemente.find((e) => e.art === 'hinweis')!;
    await klick(zeile(vb.id));
    const vorher = lv().elemente.length;
    await taste('v', { ctrlKey: true });
    // beide oben eingefügt: die Abschnittskopie und dahinter der Hinweis auf derselben Ebene
    expect(lv().elemente.length).toBe(vorher + 2);
    const i = lv().elemente.findIndex((e) => e.id === vb.id);
    expect(lv().elemente.slice(i + 1, i + 3).map((e) => e.art)).toEqual(['abschnitt', 'hinweis']);
  });
});

describe('Suchen & Ersetzen, LV prüfen', () => {
  it('Strg+H öffnet den Dialog; „Alle ersetzen“ ersetzt in Kurz- und Langtexten (ein Schritt im Verlauf)', async () => {
    await taste('h', { ctrlKey: true });
    await warte(() => document.querySelector('.ava-suchen-dialog'));
    const [suche, ersatz] = [...document.querySelectorAll<HTMLInputElement>('.ava-suchen-dialog .feldraster input')];
    await act(async () => tippe(suche, 'Kunststoff'));
    await act(async () => tippe(ersatz, 'Holz'));
    expect(document.querySelector('.ava-suchen-dialog [role="status"]')!.textContent).toMatch(/Fundstellen in \d+ Elementen/);
    const anzahl = document.querySelectorAll('.ava-suchen-dialog tbody tr').length;
    expect(anzahl).toBeGreaterThan(0);
    await act(async () => dialogKnopf('Alle ersetzen')!.click());
    expect(pos().some((p) => p.kurztext.includes('Kunststoff'))).toBe(false);
    expect(pos().filter((p) => p.kurztext.includes('Holz')).length).toBeGreaterThan(0);
    expect(document.querySelector('.ava-suchen-dialog .meldung.ok')!.textContent).toMatch(/ersetzt – rückgängig mit Strg\+Z/);
    act(() => useAva.getState().lvRueckgaengig());
    expect(pos().some((p) => p.kurztext.includes('Kunststoff'))).toBe(true);
  });

  it('LV prüfen nennt eine Position ohne Menge; „Zeigen“ wählt sie und schließt den Dialog', async () => {
    const p = pos()[0];
    act(() =>
      useAva.getState().lvAendern((l) => {
        const kopie = structuredClone(l);
        const ziel = positionen(kopie).find((x) => x.pos.id === p.id)!.pos;
        ziel.menge = null;
        return kopie;
      }),
    );
    const mehr = host.querySelector<HTMLButtonElement>('.ava-lv-leiste button[aria-label="Mehr"]')!;
    await act(async () => mehr.click());
    await warte(() => [...document.querySelectorAll('[role="menuitem"]')].find((m) => m.textContent?.includes('LV prüfen')));
    await act(async () => ([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((m) => m.textContent?.includes('LV prüfen')) as HTMLElement).click());
    await warte(() => document.querySelector('.ava-pruefen-dialog'));
    const zeileText = document.querySelector('.ava-pruefen-dialog tbody tr')!.textContent!;
    expect(zeileText).toContain('ohne Menge');
    await act(async () => dialogKnopf('Zeigen')!.click());
    expect(document.querySelector('.ava-pruefen-dialog')).toBeNull();
    expect(useAva.getState().auswahl).toBe(p.id);
  });
});
