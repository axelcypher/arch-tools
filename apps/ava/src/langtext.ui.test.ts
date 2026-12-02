// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Langtext } from './components/lv/Langtext';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: ReturnType<typeof createRoot> | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});

const zeige = (onChange: (f: unknown) => void, nurLesen = false) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => {
    root = createRoot(host);
    root.render(createElement(Langtext, { wert: [{ laeufe: [{ text: 'Mauerwerk' }] }], onChange, nurLesen }));
  });
  return host.querySelector<HTMLElement>('[role="textbox"]')!;
};

/** Schreibmarke ans Ende des Texts setzen */
const ansEnde = (el: HTMLElement) => {
  const text = el.querySelector('p')!.firstChild!;
  const r = document.createRange();
  r.setStart(text, text.textContent!.length);
  r.collapse(true);
  const sel = window.getSelection()!;
  sel.removeAllRanges();
  sel.addRange(r);
};

const tab = (el: HTMLElement, shiftKey = false) => {
  const e = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, bubbles: true, cancelable: true });
  act(() => void el.dispatchEvent(e));
  return e;
};

describe('Langtext: Tab', () => {
  it('Tab setzt einen Tabulator an der Schreibmarke und bleibt im Feld; beim Verlassen kommt er als \\t an', () => {
    const onChange = vi.fn();
    const flaeche = zeige(onChange);
    act(() => flaeche.focus());
    ansEnde(flaeche);
    const e = tab(flaeche);
    expect(e.defaultPrevented).toBe(true);
    expect(flaeche.textContent).toBe('Mauerwerk ');
    act(() => flaeche.blur());
    expect(onChange).toHaveBeenCalledWith([{ laeufe: [{ text: 'Mauerwerk\t' }] }]);
  });

  it('Umschalt+Tab verlässt das Feld wie gewohnt (kein Tabulator)', () => {
    const flaeche = zeige(vi.fn());
    act(() => flaeche.focus());
    ansEnde(flaeche);
    expect(tab(flaeche, true).defaultPrevented).toBe(false);
    expect(flaeche.textContent).toBe('Mauerwerk');
  });
});
