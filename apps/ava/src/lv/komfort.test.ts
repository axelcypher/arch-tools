import { describe, expect, it } from 'vitest';
import type { Abschnitt, Hinweis, LvElement, Position } from './modell';
import { leeresLv } from './modell';
import { ersetzen, suchen, suchMuster } from './suchen';
import { lvPruefen } from './pruefen';
import { verschiebe, wurzeln } from './mehrfach';

const abschnitt = (id: string, kinder: LvElement[] = [], extra: Partial<Abschnitt> = {}): Abschnitt => ({ id, art: 'abschnitt', oz: '01', kurztext: id, langtext: [], kinder, ...extra });
const position = (id: string, extra: Partial<Position> = {}): Position => ({
  id,
  art: 'position',
  oz: '0010',
  kurztext: id,
  langtext: [{ laeufe: [{ text: 'Text' }] }],
  einheit: 'm',
  menge: 1,
  positionsart: 'normal',
  kostengruppe: '330',
  preise: { '0': { ep: 1 } },
  ...extra,
});
const hinweis = (id: string): Hinweis => ({ id, art: 'hinweis', kurztext: id, langtext: [] });
const lvMit = (elemente: LvElement[]) => ({ ...leeresLv(), elemente });
const ids = (liste: LvElement[]): unknown[] => liste.map((e) => (e.art === 'abschnitt' ? [e.id, ids(e.kinder)] : e.id));
const OPT = { text: '', grossKlein: false, ganzesWort: false, kurztext: true, langtext: true };

describe('Suchen & Ersetzen', () => {
  const lv = lvMit([
    abschnitt('Mauerwerk', [
      position('Mauerwerk KS 17,5', { langtext: [{ laeufe: [{ text: 'Mauerwerk aus ' }, { text: 'Kalksandstein', fett: true }, { text: ', Mauerwerksfestigkeit 12' }] }] }),
      position('Putz', { langtext: [{ laeufe: [{ text: 'Mauer' }, { text: 'werk', fett: true }, { text: ' verputzen' }] }] }),
    ]),
  ]);

  it('findet in Kurz- und Langtext, ohne Groß-/Kleinschreibung; Fundstellen über eine Formatgrenze werden gezählt', () => {
    const t = suchen(lv, { ...OPT, text: 'mauerwerk' });
    expect(t.map((x) => [x.id, x.imKurztext, x.imLangtext, x.ueberFormat])).toEqual([
      ['Mauerwerk', 1, 0, 0],
      ['Mauerwerk KS 17,5', 1, 2, 0],
      ['Putz', 0, 1, 1],
    ]);
    expect(t[1].auszug).toBe('Mauerwerk KS 17,5');
  });

  it('ganzes Wort und Groß-/Kleinschreibung; Sonderzeichen im Suchtext gelten wörtlich', () => {
    expect(suchen(lv, { ...OPT, text: 'Mauerwerk', ganzesWort: true }).map((x) => x.imLangtext)).toEqual([0, 1, 1]);
    expect(suchen(lv, { ...OPT, text: 'mauerwerk', grossKlein: true })).toEqual([]);
    expect(suchMuster({ text: '17,5 (KS)', grossKlein: false, ganzesWort: false })!.test('Wand 17,5 (KS)')).toBe(true);
    expect(suchMuster({ text: '', grossKlein: false, ganzesWort: false })).toBeNull();
  });

  it('ersetzt je Lauf (Formatierung bleibt), wörtlich ($1 bleibt $1), in allen oder nur gewählten Treffern', () => {
    const r = ersetzen(lv, { ...OPT, text: 'Mauerwerk', ganzesWort: true }, 'Wand $1');
    expect(r.anzahl).toBe(3);
    const p = (r.lv.elemente[0] as Abschnitt).kinder[0] as Position;
    expect(p.kurztext).toBe('Wand $1 KS 17,5');
    expect(p.langtext[0].laeufe).toEqual([{ text: 'Wand $1 aus ' }, { text: 'Kalksandstein', fett: true }, { text: ', Mauerwerksfestigkeit 12' }]);
    // nur ein Element
    const nur = ersetzen(lv, { ...OPT, text: 'Mauerwerk' }, 'X', ['Mauerwerk']);
    expect(nur.anzahl).toBe(1);
    expect(((nur.lv.elemente[0] as Abschnitt).kinder[0] as Position).kurztext).toBe('Mauerwerk KS 17,5');
    // Fundstelle über eine Formatgrenze bleibt stehen
    const putz = ersetzen(lv, { ...OPT, text: 'Mauerwerk' }, 'X', ['Putz']);
    expect(putz.anzahl).toBe(0);
    expect(putz.lv).toBe(lv);
  });

  it('ganzes Wort an einer Formatgrenze: „Wand“ fett + „e aus“ ist kein Treffer und wird nicht verfälscht', () => {
    const w = lvMit([position('p', { kurztext: 'x', langtext: [{ laeufe: [{ text: 'Wand', fett: true }, { text: 'e aus' }] }, { laeufe: [{ text: 'Wand' }] }] })]);
    const o = { ...OPT, text: 'Wand', ganzesWort: true };
    expect(suchen(w, o).map((t) => [t.imLangtext, t.ueberFormat])).toEqual([[1, 0]]);
    const r = ersetzen(w, o, 'Mauer');
    expect(r.anzahl).toBe(1);
    expect((r.lv.elemente[0] as Position).langtext.map((a) => a.laeufe.map((l) => l.text).join(''))).toEqual(['Wande aus', 'Mauer']);
  });

  it('nur im Langtext bzw. nur im Kurztext', () => {
    expect(suchen(lv, { ...OPT, text: 'Mauerwerk', kurztext: false }).map((x) => x.id)).toEqual(['Mauerwerk KS 17,5', 'Putz']);
    expect(suchen(lv, { ...OPT, text: 'verputzen', langtext: false })).toEqual([]);
  });
});

describe('LV prüfen', () => {
  it('meldet fehlende Angaben, wichtige (Kurztext, Menge, Einheit) gekennzeichnet; vollständige Positionen und Hinweise nicht', () => {
    const lv = lvMit([
      hinweis('h'),
      abschnitt('A', [position('ok'), position('Neue Position', { menge: null, einheit: ' ', langtext: [], kostengruppe: undefined, preise: {} })]),
      abschnitt('Neuer Abschnitt'),
    ]);
    expect(lvPruefen(lv)).toEqual([
      {
        id: 'Neue Position',
        kurztext: 'Neue Position',
        maengel: ['ohne Kurztext', 'ohne Menge', 'ohne Einheit', 'ohne Langtext', 'ohne Kostengruppe', 'ohne Preis im Kostenansatz'],
        wichtig: true,
      },
      { id: 'Neuer Abschnitt', kurztext: 'Neuer Abschnitt', maengel: ['Abschnitt leer', 'ohne Bezeichnung'], wichtig: false },
    ]);
  });
});

describe('Mehrfachauswahl und Ziehen', () => {
  const el = (): LvElement[] => [abschnitt('A', [position('a1'), position('a2'), position('a3')]), abschnitt('B', [position('b1')]), abschnitt('C', [abschnitt('C1', [position('c1')])])];

  it('Wurzeln: ein gewählter Abschnitt nimmt seinen Inhalt mit; Reihenfolge wie im LV', () => {
    expect(wurzeln(el(), ['b1', 'a3', 'A', 'a1']).map((e) => e.id)).toEqual(['A', 'b1']);
  });

  it('verschiebt mehrere Positionen vor, hinter und in ein Ziel – in LV-Reihenfolge', () => {
    expect(ids(verschiebe(el(), ['a3', 'a1'], 'b1', 'nach', 2)!)).toEqual([
      ['A', ['a2']],
      ['B', ['b1', 'a1', 'a3']],
      ['C', [['C1', ['c1']]]],
    ]);
    expect(ids(verschiebe(el(), ['b1'], 'a1', 'vor', 2)!)).toEqual([
      ['A', ['b1', 'a1', 'a2', 'a3']],
      ['B', []],
      ['C', [['C1', ['c1']]]],
    ]);
    expect(ids(verschiebe(el(), ['a2'], 'C1', 'in', 2)!)).toEqual([
      ['A', ['a1', 'a3']],
      ['B', ['b1']],
      ['C', [['C1', ['c1', 'a2']]]],
    ]);
  });

  it('verweigert: in sich selbst, Position hinter einen Abschnitt derselben Ebene, zu tiefe Abschnitte, unverändert', () => {
    expect(verschiebe(el(), ['C'], 'c1', 'nach', 2)).toBeNull();
    expect(verschiebe(el(), ['a1'], 'B', 'nach', 2)).toBeNull();
    expect(verschiebe(el(), ['C'], 'A', 'in', 2)).toBeNull();
    expect(verschiebe(el(), ['B'], 'A', 'in', 3)).not.toBeNull();
    expect(verschiebe(el(), ['a1'], 'a2', 'vor', 2)).toBeNull();
    expect(verschiebe(el(), ['a1'], 'a1', 'vor', 2)).toBeNull();
  });

  it('Abschnitte umsortieren und Hinweise frei verschieben', () => {
    expect(ids(verschiebe(el(), ['C'], 'A', 'vor', 2)!).map((x) => (x as unknown[])[0])).toEqual(['C', 'A', 'B']);
    const mitHinweis = [hinweis('h'), ...el()];
    expect(ids(verschiebe(mitHinweis, ['h'], 'b1', 'nach', 2)!)[1]).toEqual(['B', ['b1', 'h']]);
  });
});
