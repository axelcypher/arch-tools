// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Langtext, bieterangabeHtml, alsHtml, ausHtml, einzugAendern, farbIndex } from './components/lv/Langtext';
import type { Formattext } from './format/rtf';
import { ERGAENZUNG_BIETER } from './format/rtf';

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

  it('Esc, dann Tab: Tab wechselt das Feld (kein Tabulator); erst das zweite Esc verlässt das Feld; der Hinweis steht sichtbar unter dem Feld', () => {
    const flaeche = zeige(vi.fn());
    act(() => flaeche.focus());
    ansEnde(flaeche);
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => void flaeche.dispatchEvent(esc));
    expect(esc.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(flaeche);
    const hinweisText = () => document.getElementById(flaeche.getAttribute('aria-describedby')!)!.textContent;
    expect(hinweisText()).toBe('Tab: weiter zum nächsten Feld. Esc: zurück zur Tabelle.');
    // eine reine Umschalttaste ändert nichts
    act(() => void flaeche.dispatchEvent(new KeyboardEvent('keydown', { key: 'Control', bubbles: true, cancelable: true })));
    expect(tab(flaeche).defaultPrevented).toBe(false);
    expect(flaeche.textContent).toBe('Mauerwerk');
    // eine andere Taste fängt Tab wieder ein
    act(() => void flaeche.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true })));
    expect(tab(flaeche).defaultPrevented).toBe(true);
    expect(hinweisText()).toContain('Esc, dann Tab');
    // zweimal Esc verlässt das Feld
    act(() => void flaeche.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
    const zweites = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => void flaeche.dispatchEvent(zweites));
    expect(zweites.defaultPrevented).toBe(false);
    expect(document.activeElement).not.toBe(flaeche);
    const hinweis = document.getElementById(flaeche.getAttribute('aria-describedby')!)!;
    expect(hinweis.className).toBe('field-hint');
    // unter dem umrandeten Kasten, nicht darin
    expect(hinweis.closest('.ava-langtext')).toBeNull();
    expect(hinweis.textContent).toContain('Esc, dann Tab');
  });

  it('nur lesen: kein Hinweis, Tab bleibt beim Feldwechsel', () => {
    const flaeche = zeige(vi.fn(), true);
    expect(flaeche.hasAttribute('aria-describedby')).toBe(false);
    expect(tab(flaeche).defaultPrevented).toBe(false);
  });

  it('Umschalt+Tab verlässt das Feld wie gewohnt (kein Tabulator)', () => {
    const flaeche = zeige(vi.fn());
    act(() => flaeche.focus());
    ansEnde(flaeche);
    expect(tab(flaeche, true).defaultPrevented).toBe(false);
    expect(flaeche.textContent).toBe('Mauerwerk');
  });
});

describe('Langtext: Formate wie AVAPLAN (Farbe, Einzug, Listen, Bieterangabe)', () => {
  const flaecheMit = (html: string) => {
    const el = document.createElement('div');
    el.innerHTML = html;
    document.body.appendChild(el);
    return el;
  };

  it('Farbe, Einzug, Nummerierung und Bieterangabe überstehen den Weg durch den Editor', () => {
    const f: Formattext = [
      { laeufe: [{ text: 'Achtung', fett: true, farbe: 1 }, { text: ' Bestand prüfen' }] },
      { laeufe: [{ text: 'Eingerückt' }], einzug: 1440 },
      { laeufe: [{ text: 'Erstens' }], liste: 'nummer' },
      { laeufe: [{ text: 'Zweitens' }], liste: 'nummer' },
      { laeufe: [{ text: "Hersteller:\n'....'", ergaenzung: `${ERGAENZUNG_BIETER}_NR=1` }, { text: "Typ: '...'", ergaenzung: `${ERGAENZUNG_BIETER}_NR=2` }] },
      { laeufe: [], ergaenzung: `${ERGAENZUNG_BIETER}_NR=2` },
      { laeufe: [{ text: '', ergaenzung: `${ERGAENZUNG_BIETER}_NR=3` }, { text: 'Ende' }] },
    ];
    expect(ausHtml(flaecheMit(alsHtml(f)))).toEqual(f);
    // leere Bieterangabe im letzten Absatz bleibt
    const schluss: Formattext = [{ laeufe: [{ text: 'Text' }] }, { laeufe: [{ text: '', ergaenzung: `${ERGAENZUNG_BIETER}_NR=4` }] }];
    expect(ausHtml(flaecheMit(alsHtml(schluss)))).toEqual(schluss);
  });

  it('Farben aus dem Browser (font color, style rgb) werden zum Index der Farbtabelle; fremde Farben entfallen', () => {
    expect(farbIndex('#FF0000')).toBe(1);
    expect(farbIndex('rgb(0, 128, 0)')).toBe(2);
    expect(farbIndex('#00f')).toBe(3);
    expect(farbIndex('#123456')).toBeUndefined();
    const el = flaecheMit('<p><font color="#0000ff">blau</font> <span style="color: rgb(255, 0, 0)">rot</span> <font color="#123456">fremd</font></p>');
    expect(ausHtml(el)[0].laeufe).toEqual([{ text: 'blau', farbe: 3 }, { text: ' ' }, { text: 'rot', farbe: 1 }, { text: ' fremd' }]);
  });

  it('Einzug vergrößern/verkleinern ändert die markierten Absätze in Stufen und kommt als einzug an', () => {
    const el = flaecheMit('<p>eins</p><p>zwei</p><ul><li>Liste</li></ul>');
    const r = document.createRange();
    r.setStart(el.querySelectorAll('p')[0].firstChild!, 1);
    r.setEnd(el.querySelectorAll('p')[1].firstChild!, 2);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(r);
    expect(einzugAendern(el, 1)).toBe(true);
    einzugAendern(el, 1);
    expect(ausHtml(el).map((a) => a.einzug)).toEqual([1440, 1440, undefined]);
    einzugAendern(el, -1);
    einzugAendern(el, -1);
    einzugAendern(el, -1);
    expect(ausHtml(el).map((a) => a.einzug)).toEqual([undefined, undefined, undefined]);
    expect(el.querySelector('p')!.hasAttribute('style')).toBe(false);
  });

  it('die eingefügte Bieterangabe ist eine Textergänzung mit Lücke zwischen Hochkommas; zwei eingefügte bleiben getrennt', () => {
    const el = flaecheMit(`<p>${bieterangabeHtml()}${bieterangabeHtml()}</p>`);
    const [absatz] = ausHtml(el);
    const [a, b] = absatz.laeufe.filter((l) => l.ergaenzung);
    expect(a.text).toBe("Hersteller / Typ:\n'..................................................'\nvom Bieter einzutragen");
    expect(a.ergaenzung).toMatch(new RegExp(`^${ERGAENZUNG_BIETER}_NR=`));
    expect(b.ergaenzung).not.toBe(a.ergaenzung);
  });

  it('Einzug wirkt auch, wenn die ganze Fläche markiert ist (Strg+A)', () => {
    const el = flaecheMit('<p>eins</p><p>zwei</p>');
    const r = document.createRange();
    r.selectNodeContents(el);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(r);
    expect(einzugAendern(el, 1)).toBe(true);
    expect(ausHtml(el).map((a) => a.einzug)).toEqual([720, 720]);
  });

  it('die Formatleiste bietet Schrift, Farben, Listen, Einzug, ² ³ und Bieterangabe in benannten Gruppen und ist mit Pfeiltasten bedienbar', () => {
    zeige(() => {});
    const gruppen = [...document.querySelectorAll('[role="toolbar"] [role="group"]')].map((g) => g.getAttribute('aria-label'));
    expect(gruppen).toEqual(['Schrift', 'Absatz', 'Einfügen']);
    const knoepfe = [...document.querySelectorAll<HTMLButtonElement>('[role="toolbar"] button')];
    // Name wie für Screenreader: aria-label, sonst der sichtbare Text
    const namen = knoepfe.map((b) => b.getAttribute('aria-label') ?? b.textContent?.trim());
    expect(namen).toEqual([
      'Fett',
      'Kursiv',
      'Unterstrichen',
      'Schriftfarbe Rot',
      'Schriftfarbe Grün',
      'Schriftfarbe Blau',
      'Ohne Format',
      '• Liste',
      '1. Liste',
      'Einzug verkleinern',
      'Einzug vergrößern',
      'Zeichen ² einfügen',
      'Zeichen ³ einfügen',
      'Bieterangabe einfügen',
    ]);
    // eine Station der Tab-Folge; ←/→, Pos1/Ende wechseln den Knopf
    expect(knoepfe.map((b) => b.tabIndex)).toEqual(knoepfe.map((_, i) => (i === 0 ? 0 : -1)));
    const taste = (key: string) => act(() => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })));
    act(() => knoepfe[0].focus());
    taste('ArrowRight');
    expect(document.activeElement).toBe(knoepfe[1]);
    expect(knoepfe[1].tabIndex).toBe(0);
    expect(knoepfe[0].tabIndex).toBe(-1);
    taste('End');
    expect(document.activeElement).toBe(knoepfe.at(-1));
    taste('ArrowRight');
    expect(document.activeElement).toBe(knoepfe[0]);
    taste('ArrowLeft');
    expect(document.activeElement).toBe(knoepfe.at(-1));
    taste('Home');
    expect(document.activeElement).toBe(knoepfe[0]);
  });
});

/**
 * Hotfix: Formatierung ging beim Verlassen des Felds verloren. Ursache war das DOM, das Chrome mit execCommand baut – happy-dom
 * führt die Befehle nicht wie Chrome aus, und die Tests prüften nur den Weg alsHtml → ausHtml mit sauberem HTML. Diese Tests
 * nehmen deshalb das HTML, das Chrome tatsächlich erzeugt (im echten Browser abgelesen), und verlassen das Feld wirklich.
 */
describe('Langtext: HTML, wie Chrome es baut, übersteht das Verlassen des Felds', () => {
  /**
   * Fläche aus HTML; `<p>` mit Blöcken darin wird von Hand verschachtelt – der HTML-Parser schlösse den Absatz vor der Liste,
   * Chrome verschachtelt aber per DOM-Befehl
   */
  const flaeche = (html: string) => {
    const el = document.createElement('div');
    el.innerHTML = html.replace(/<p data-hier><\/p>/g, '<span data-hier></span>');
    document.body.appendChild(el);
    return el;
  };
  const inAbsatz = (el: HTMLElement) => {
    for (const platz of Array.from(el.querySelectorAll('span[data-hier]'))) {
      const p = document.createElement('p');
      while (platz.nextSibling && !(platz.nextSibling instanceof HTMLElement && platz.nextSibling.dataset.ende !== undefined)) p.appendChild(platz.nextSibling);
      platz.nextSibling?.remove();
      platz.replaceWith(p);
    }
    return el;
  };
  /** `<p data-hier></p>…<i data-ende></i>` steht für einen Absatz, der alles dazwischen (auch Listen) enthält */
  const lies = (html: string) => ausHtml(inAbsatz(flaeche(html)));

  it('Liste im Absatz (<p><ol>…</ol></p>) bleibt Liste, Absätze davor und danach kleben nicht zusammen', () => {
    expect(lies('<p>Vorbemerkungen</p><p data-hier></p><ol><li>Planunterlagen</li><li>VOB</li></ol><div>Danach</div><div><ul><li>Skonto</li><li>Sicherheit</li></ul></div><i data-ende></i>')).toEqual([
      { laeufe: [{ text: 'Vorbemerkungen' }] },
      { laeufe: [{ text: 'Planunterlagen' }], liste: 'nummer' },
      { laeufe: [{ text: 'VOB' }], liste: 'nummer' },
      { laeufe: [{ text: 'Danach' }] },
      { laeufe: [{ text: 'Skonto' }], liste: 'punkt' },
      { laeufe: [{ text: 'Sicherheit' }], liste: 'punkt' },
    ]);
  });

  it('Text vor einer Liste im selben Absatz, neue Zeilen als <div> und Text direkt in der Fläche werden eigene Absätze', () => {
    expect(lies('frei<div>Zeile <b>fett</b></div><div><br></div><p data-hier></p>vor<ol><li>eins<br></li></ol>nach<i data-ende></i><p></p>')).toEqual([
      { laeufe: [{ text: 'frei' }] },
      { laeufe: [{ text: 'Zeile ' }, { text: 'fett', fett: true }] },
      { laeufe: [] },
      { laeufe: [{ text: 'vor' }] },
      { laeufe: [{ text: 'eins' }], liste: 'nummer' },
      { laeufe: [{ text: 'nach' }] },
    ]);
  });

  it('Leerraum aus dem Quelltext zwischen Blöcken ergibt keine Absätze; verschachtelte Listen, Einzug und leere Bieterangabe bleiben', () => {
    expect(lies('<p>a</p> <p>b</p>\n<ol> <li>x</li> </ol>')).toEqual([{ laeufe: [{ text: 'a' }] }, { laeufe: [{ text: 'b' }] }, { laeufe: [{ text: 'x' }], liste: 'nummer' }]);
    expect(lies('<p><b>a</b>\n<i>b</i></p>')[0].laeufe).toEqual([{ text: 'a', fett: true }, { text: ' ' }, { text: 'b', kursiv: true }]);
    expect(lies('<ul><li>a<ol><li>b</li></ol>c</li></ul>')).toEqual([
      { laeufe: [{ text: 'a' }], liste: 'punkt' },
      { laeufe: [{ text: 'b' }], liste: 'nummer' },
      { laeufe: [{ text: 'c' }], liste: 'punkt' },
    ]);
    expect(lies('<p data-einzug="720" data-hier></p>vor<ol><li>eins</li></ol>nach<i data-ende></i>')).toEqual([
      { laeufe: [{ text: 'vor' }] },
      { laeufe: [{ text: 'eins' }], liste: 'nummer' },
      { laeufe: [{ text: 'nach' }] },
    ]);
    expect(lies('<p>Text</p><div><p data-ergaenzung="APTSE=2_TE=B_NR=9"><br></p></div>')).toEqual([{ laeufe: [{ text: 'Text' }] }, { laeufe: [], ergaenzung: 'APTSE=2_TE=B_NR=9' }]);
  });

  it('„nicht fett“ in fettem Text (span font-weight: normal) bleibt nicht fett; umgefärbtes <font> zählt mit der neuen Farbe', () => {
    expect(lies('<p><b>fett <span style="font-weight: normal">normal</span></b> <i>k<span style="font-style: normal">n</span></i></p>')[0].laeufe).toEqual([
      { text: 'fett ', fett: true },
      { text: 'normal ' },
      { text: 'k', kursiv: true },
      { text: 'n' },
    ]);
    // Chrome ändert beim Umfärben das color-Attribut des vorhandenen <font>, data-farbe bleibt alt stehen
    expect(lies('<p><font data-farbe="1" color="#0000ff">blau</font></p>')[0].laeufe).toEqual([{ text: 'blau', farbe: 3 }]);
    // ohne Bildschirmfarbe (nicht angebotene Farbe aus der Datei) hält data-farbe den Index
    expect(lies('<p><font data-farbe="7">dunkel</font></p>')[0].laeufe).toEqual([{ text: 'dunkel', farbe: 7 }]);
  });

  it('echtes Verlassen des Felds: übernommen wird die volle Struktur, und nach dem Neuzeichnen steht sie wieder im Feld', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    let wert: Formattext = [{ laeufe: [{ text: 'Mauerwerk' }] }];
    const onChange = vi.fn((f: Formattext) => (wert = f));
    const zeichne = () => root!.render(createElement(Langtext, { wert, onChange }));
    act(() => {
      root = createRoot(host);
      zeichne();
    });
    const feld = host.querySelector<HTMLElement>('[role="textbox"]')!;
    act(() => feld.focus());
    // so sieht die Fläche in Chrome nach Fett, Farbe und „1. Liste“ aus
    feld.innerHTML = '<p><b><font color="#ff0000">Mauerwerk</font></b></p><p></p>';
    const liste = document.createElement('ol');
    liste.innerHTML = '<li>Eins</li><li>Zwei</li>';
    feld.lastElementChild!.appendChild(liste);
    expect(feld.innerHTML).toContain('<p><ol>');
    act(() => void feld.dispatchEvent(new Event('input', { bubbles: true })));
    act(() => feld.blur());
    expect(document.activeElement).not.toBe(feld);
    const erwartet: Formattext = [
      { laeufe: [{ text: 'Mauerwerk', fett: true, farbe: 1 }] },
      { laeufe: [{ text: 'Eins' }], liste: 'nummer' },
      { laeufe: [{ text: 'Zwei' }], liste: 'nummer' },
    ];
    expect(onChange).toHaveBeenCalledWith(erwartet);
    // die Ansicht zeichnet mit dem übernommenen Wert neu – Fett, Farbe und Liste bleiben sichtbar
    act(() => zeichne());
    expect(feld.querySelector('b')?.textContent).toBe('Mauerwerk');
    expect(feld.querySelector('font')?.getAttribute('color')).toBe('#ff0000');
    expect(Array.from(feld.querySelectorAll('ol > li')).map((li) => li.textContent)).toEqual(['Eins', 'Zwei']);
    // erneut hinein und hinaus ändert nichts mehr
    act(() => feld.focus());
    act(() => feld.blur());
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
