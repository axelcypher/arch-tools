// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { demoLaden } from './demo';
import type { Abschnitt, Lv, Position } from './lv/modell';
import { aendereElement, istFortlaufend, neuNummerieren } from './lv/modell';
import { useOzAutomatik } from './lv/ozAutomatik';
import { useLvAblage } from './lv/ablage';
import { useAva } from './store';
import { GewerkAnsicht } from './components/GewerkAnsicht';
import { MenueHost } from '@core/ui/Menue';
import { RueckfrageHost } from '@core/ui/Rueckfrage';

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
const abschnitt02 = () => lv().elemente.find((e): e is Abschnitt => e.art === 'abschnitt' && e.oz === '02')!;
const positionenIn02 = () => abschnitt02().kinder.filter((k): k is Position => k.art === 'position');
const knopf = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
const menuePunkte = () => [...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')];

const positionenMit = (l: Lv) => {
  const out: { pos: Position }[] = [];
  const rek = (liste: Lv['elemente']) => liste.forEach((e) => (e.art === 'position' ? out.push({ pos: e }) : e.art === 'abschnitt' && rek(e.kinder)));
  rek(l.elemente);
  return out;
};

beforeEach(async () => {
  host = document.createElement('div');
  document.body.appendChild(host);
  await demoLaden();
  useOzAutomatik.setState({ an: true });
  useLvAblage.setState({ element: null });
  await act(() => {
    root = createRoot(host);
    root.render(createElement('div', null, createElement(GewerkAnsicht, { gewerk: 'G8', tab: 'lv' }), createElement(MenueHost), createElement(RueckfrageHost)));
  });
  await warte(() => useAva.getState().lv && host.querySelector('.ava-lv-zeilen'));
  // Ausgangslage: fortlaufend nummeriert, ohne Angebote
  useAva.getState().lvAendern((l): Lv => ({ ...l, bieter: l.bieter.filter((b) => b.id === 0), auftrag: null, nachtraege: [], elemente: neuNummerieren(l.elemente, l.ozMaske) }));
  useAva.getState().lvAendern((l) => {
    let elemente = l.elemente;
    for (const { pos } of positionenMit(l))
      elemente = aendereElement(elemente, pos.id, (p) => {
        const ka = (p as Position).preise['0'];
        const preise: Position['preise'] = ka ? { '0': ka } : {};
        return { ...(p as Position), nachtrag: undefined, preise };
      });
    return { ...l, elemente };
  });
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

describe('Komfort im LV', () => {
  it('Duplizieren als Knopf; die OZ werden fortlaufend nachgeführt', async () => {
    const [erste, zweite] = positionenIn02();
    expect(zweite).toBeTruthy();
    await act(() => useAva.getState().setAuswahl(erste.id));
    expect(knopf('Position duplizieren').disabled).toBe(false);
    await act(async () => knopf('Position duplizieren').click());
    const neu = positionenIn02();
    expect(neu[1].kurztext).toBe(erste.kurztext);
    expect(neu[1].id).toBe(useAva.getState().auswahl);
    expect(neu.map((p) => p.oz).slice(0, 3)).toEqual(['0010', '0020', '0030']);
    expect(neu[2].id).toBe(zweite.id);
    expect(istFortlaufend(lv().elemente, lv().ozMaske)).toBe(true);
  });

  it('ausgeschaltet: die Kopie bekommt eine Zwischen-OZ, die übrigen behalten ihre Nummer', async () => {
    useOzAutomatik.setState({ an: false });
    const [erste, zweite] = positionenIn02();
    await act(() => useAva.getState().setAuswahl(erste.id));
    await act(async () => knopf('Position duplizieren').click());
    expect(
      positionenIn02()
        .map((p) => p.oz)
        .slice(0, 3),
    ).toEqual(['0010', '0015', zweite.oz]);
  });

  it('mit eingetragenen Bietern (LV verschickt) bleiben die übrigen OZ, die Kopie bekommt eine Zwischen-OZ', async () => {
    useAva.getState().lvAendern((l) => ({ ...l, bieter: [...l.bieter, { id: 1, name: 'Muster Bau GmbH' }] }));
    const [erste, zweite] = positionenIn02();
    await act(() => useAva.getState().setAuswahl(erste.id));
    await act(async () => knopf('Position duplizieren').click());
    expect(
      positionenIn02()
        .map((p) => p.oz)
        .slice(0, 3),
    ).toEqual(['0010', '0015', zweite.oz]);
  });

  it('Ausschneiden im Menü „Mehr“ führt die OZ nach', async () => {
    const [erste, zweite] = positionenIn02();
    await act(() => useAva.getState().setAuswahl(erste.id));
    const mehr = host.querySelector<HTMLButtonElement>('.ava-lv-leiste .werkzeugleiste-mehr button, .ava-lv-leiste button[aria-label="Mehr"]')!;
    await act(async () => mehr.click());
    await act(async () =>
      menuePunkte()
        .find((p) => p.textContent?.startsWith('Ausschneiden'))!
        .click(),
    );
    const danach = positionenIn02();
    expect(danach[0].id).toBe(zweite.id);
    expect(danach[0].oz).toBe('0010');
  });

  it('Hinweis im Kartenfuß: „Nächste auffällige OZ zeigen“ springt zur nächsten auffälligen Zeile', async () => {
    const [erste, zweite, dritte] = positionenIn02();
    useAva.getState().lvAendern((l) => ({ ...l, elemente: aendereElement(l.elemente, dritte.id, (p) => ({ ...p, oz: zweite.oz })) }));
    await act(() => useAva.getState().setAuswahl(erste.id));
    await warte(() => host.querySelector('.ava-oz-warnung'));
    // der Grund steht auch als Text in der Zelle
    expect(host.querySelector(`[data-id="${zweite.id}"] td.ava-oz-problem`)?.textContent).toContain('OZ doppelt');
    await act(async () => host.querySelector<HTMLButtonElement>('.ava-oz-warnung')!.click());
    await act(async () =>
      menuePunkte()
        .find((p) => p.textContent === 'Nächste auffällige OZ zeigen')!
        .click(),
    );
    expect(useAva.getState().auswahl).toBe(zweite.id);
    await act(async () => host.querySelector<HTMLButtonElement>('.ava-oz-warnung')!.click());
    await act(async () =>
      menuePunkte()
        .find((p) => p.textContent === 'Nächste auffällige OZ zeigen')!
        .click(),
    );
    expect(useAva.getState().auswahl).toBe(dritte.id);
  });

  it('„Abschnitt neu nummerieren“ fragt bei festen OZ nach; Abbrechen ändert nichts', async () => {
    const [erste, zweite] = positionenIn02();
    useAva.getState().lvAendern((l) => ({ ...l, bieter: [...l.bieter, { id: 1, name: 'Muster Bau GmbH' }], elemente: aendereElement(l.elemente, zweite.id, (p) => ({ ...p, oz: '0090' })) }));
    await act(() => useAva.getState().setAuswahl(erste.id));
    const oz = [...host.querySelectorAll<HTMLButtonElement>('.ava-lv-leiste button')].find((b) => b.textContent?.startsWith('OZ'))!;
    const waehlen = async () => {
      await act(async () => oz.click());
      await act(async () =>
        menuePunkte()
          .find((p) => p.textContent === 'Abschnitt 02 neu nummerieren')!
          .click(),
      );
      await warte(() => document.querySelector('.modal.rf'));
      return document.querySelector('.modal.rf')!;
    };
    let dialog = await waehlen();
    expect(dialog.textContent).toContain('Bieter eingetragen');
    await act(async () => [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Abbrechen')!.click());
    expect(positionenIn02()[1].oz).toBe('0090');
    dialog = await waehlen();
    await act(async () => [...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Neu nummerieren')!.click());
    await warte(() => positionenIn02()[1].oz === '0020');
    expect(positionenIn02()[1].oz).toBe('0020');
  });

  it('Kopieren und Einfügen als Knöpfe', async () => {
    const [erste] = positionenIn02();
    const vorher = positionenIn02().length;
    await act(() => useAva.getState().setAuswahl(erste.id));
    expect(knopf('Einfügen').disabled).toBe(true);
    await act(async () => knopf('Position kopieren').click());
    expect(knopf('Einfügen').disabled).toBe(false);
    await act(async () => knopf('Einfügen').click());
    expect(positionenIn02().length).toBe(vorher + 1);
  });

  it('Menü „OZ“: Abschnitt neu nummerieren, automatisch nachführen umschalten', async () => {
    const [erste, zweite] = positionenIn02();
    useAva.getState().lvAendern((l) => ({
      ...l,
      elemente: aendereElement(
        aendereElement(l.elemente, erste.id, (p) => ({ ...p, oz: '0070' })),
        zweite.id,
        (p) => ({ ...p, oz: '0070' }),
      ),
    }));
    // Hinweis im Kartenfuß und markierte OZ
    await warte(() => host.querySelector('.ava-oz-warnung'));
    expect(host.querySelector('.ava-oz-warnung')?.textContent).toContain('OZ doppelt');
    expect(host.querySelectorAll('td.ava-oz-problem').length).toBeGreaterThanOrEqual(2);
    await act(() => useAva.getState().setAuswahl(zweite.id));
    const oz = [...host.querySelectorAll<HTMLButtonElement>('.ava-lv-leiste button')].find((b) => b.textContent?.startsWith('OZ'))!;
    await act(async () => oz.click());
    const punkte = menuePunkte();
    expect(punkte.map((p) => p.textContent)).toContain('Abschnitt 02 neu nummerieren');
    await act(async () => punkte.find((p) => p.textContent === 'Abschnitt 02 neu nummerieren')!.click());
    expect(
      positionenIn02()
        .map((p) => p.oz)
        .slice(0, 2),
    ).toEqual(['0010', '0020']);
    await warte(() => !host.querySelector('.ava-oz-warnung'));
    expect(host.querySelector('.ava-oz-warnung')).toBeNull();
    // umschalten
    await act(async () => oz.click());
    await act(async () =>
      menuePunkte()
        .find((p) => p.textContent?.startsWith('OZ automatisch nachführen'))!
        .click(),
    );
    expect(useOzAutomatik.getState().an).toBe(false);
  });

  it('Menge als Rechnung: „3*2,5+0,5“ ergibt 8', async () => {
    const [erste] = positionenIn02();
    const feld = host.querySelector<HTMLInputElement>(`[data-id="${erste.id}"] input[aria-label^="Menge"]`)!;
    await act(async () => {
      feld.focus();
      tippe(feld, '3*2,5+0,5');
    });
    await act(async () => feld.blur());
    expect(positionenIn02()[0].menge).toBe(8);
    expect(feld.value).toBe('8');
  });
});
