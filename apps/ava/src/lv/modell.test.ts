import { describe, expect, it } from 'vitest';
import type { Abschnitt, LvElement, Position } from './modell';
import { abschnittNeuNummerieren, istFortlaufend, leeresLv, ozFestGrund, ozProbleme, positionsOrt, STANDARD_OZ_MASKE, zwischenOz } from './modell';
import { fuerEinfuegen } from '../components/lv/LvEditor';

const abschnitt = (id: string, kinder: LvElement[] = []): Abschnitt => ({ id, art: 'abschnitt', oz: '01', kurztext: id, langtext: [], kinder });
const position = (id: string, preise: Position['preise'] = {}): Position => ({ id, art: 'position', oz: '0010', kurztext: id, langtext: [], einheit: 'm', menge: 1, positionsart: 'normal', preise });

describe('positionsOrt (keine Positionen neben Abschnitten)', () => {
  it('am Ende der obersten Ebene mit Abschnitten: ans Ende des letzten Abschnitts', () => {
    const el = [abschnitt('A'), abschnitt('B', [position('p')])];
    expect(positionsOrt(el, null)).toMatchObject({ in: 'B', tiefe: 1 });
  });
  it('steigt bis in den letzten Unterabschnitt ab', () => {
    const el = [abschnitt('A', [abschnitt('A1'), abschnitt('A2')])];
    expect(positionsOrt(el, null)).toMatchObject({ in: 'A2', tiefe: 2 });
    expect(positionsOrt(el, 'A')).toMatchObject({ in: 'A2', tiefe: 2 });
  });
  it('hinter einem Element nach einem Abschnitt: in diesen Abschnitt', () => {
    const el = [abschnitt('A'), position('p'), abschnitt('B')];
    expect(positionsOrt(el, null, 2)).toMatchObject({ in: 'A', tiefe: 1 });
  });
  it('vor dem ersten Abschnitt bzw. in einer Ebene ohne Abschnitte: unverändert', () => {
    const el = [position('p'), abschnitt('A', [position('q')])];
    expect(positionsOrt(el, null, 1)).toMatchObject({ in: null, index: 1, tiefe: 0 });
    expect(positionsOrt(el, 'A', 1)).toMatchObject({ in: 'A', index: 1, tiefe: 1 });
  });
  it('mit Index in einer verschachtelten Ebene: in den Unterabschnitt davor', () => {
    const el = [abschnitt('A', [abschnitt('A1', [position('q')]), abschnitt('A2')])];
    expect(positionsOrt(el, 'A', 1)).toMatchObject({ in: 'A1', tiefe: 2 });
  });
});

describe('fuerEinfuegen', () => {
  it('neue Kennungen, ohne Dateikennung, von den Preisen nur der Kostenansatz – auch in Abschnitten', () => {
    const p = { ...position('p', { '0': { ep: 10 }, '1': { ep: 12 } }), xmlId: 7, nachtrag: 2 };
    const k = fuerEinfuegen(abschnitt('A', [p])) as Abschnitt;
    expect(k.id).not.toBe('A');
    const kp = k.kinder[0] as Position;
    expect(kp.id).not.toBe('p');
    expect(kp.xmlId).toBeUndefined();
    expect(kp.preise).toEqual({ '0': { ep: 10 } });
    expect(kp.nachtrag).toBeUndefined();
    expect(p.preise['1']).toEqual({ ep: 12 });
  });
});

describe('OZ nachführen', () => {
  const ab = (id: string, oz: string, kinder: LvElement[] = []): Abschnitt => ({ ...abschnitt(id, kinder), oz });
  const pos = (id: string, oz: string, preise: Position['preise'] = {}): Position => ({ ...position(id, preise), oz });
  const lvMit = (elemente: LvElement[]) => ({ ...leeresLv(), elemente });

  it('istFortlaufend: wie „Neu nummerieren“, führende Nullen egal', () => {
    expect(istFortlaufend([ab('A', '1', [pos('a', '10'), pos('b', '0020')]), ab('B', '02')], STANDARD_OZ_MASKE)).toBe(true);
    expect(istFortlaufend([ab('A', '01', [pos('a', '0010'), pos('b', '0030')])], STANDARD_OZ_MASKE)).toBe(false);
    expect(istFortlaufend([ab('A', '01', [pos('a', '0010'), pos('b', '1a')])], STANDARD_OZ_MASKE)).toBe(false);
    // Hinweise haben keine OZ und zählen nicht
    expect(istFortlaufend([{ id: 'h', art: 'hinweis', kurztext: 'H', langtext: [] }, ab('A', '01', [pos('a', '0010')])], STANDARD_OZ_MASKE)).toBe(true);
  });

  it('ozFestGrund: Angebote, Auftrag und Nachträge halten die OZ fest', () => {
    expect(ozFestGrund(lvMit([pos('a', '0010', { '0': { ep: 1 } })]))).toBeNull();
    expect(ozFestGrund(lvMit([pos('a', '0010', { '1': { ep: 1 } })]))).toMatch(/Angebote/);
    expect(ozFestGrund({ ...lvMit([]), auftrag: { bieterId: 1 } })).toMatch(/Auftrag/);
    expect(ozFestGrund(lvMit([{ ...pos('a', '0010'), nachtrag: 1 }]))).toMatch(/Nachträge/);
    // nach dem Versand: Bieter eingetragen, noch ohne Preise
    expect(
      ozFestGrund({
        ...lvMit([pos('a', '0010')]),
        bieter: [
          { id: 0, name: 'Kostenansatz' },
          { id: 1, name: 'Muster Bau GmbH' },
        ],
      }),
    ).toMatch(/Bieter/);
  });

  it('zwischenOz: zwischen die Nachbarn, sonst ans Ende', () => {
    const liste = [pos('a', '0010'), pos('b', '0020'), pos('c', '0021')];
    expect(zwischenOz(liste, 1, 'position', 4, 10)).toBe('0015');
    expect(zwischenOz(liste, 0, 'position', 4, 10)).toBe('0005');
    expect(zwischenOz(liste, 2, 'position', 4, 10)).toBe('0031');
    expect(zwischenOz(liste, undefined, 'position', 4, 10)).toBe('0031');
    expect(zwischenOz([ab('A', '01'), ab('B', '03')], 1, 'abschnitt', 2, 1)).toBe('02');
    // kein Platz zwischen 01 und 02: hinter die höchste (wird dann als „nicht aufsteigend“ markiert)
    expect(zwischenOz([ab('A', '01'), ab('B', '02')], 1, 'abschnitt', 2, 1)).toBe('03');
  });

  it('ozProbleme: doppelte und absteigende OZ, Lücken sind kein Problem', () => {
    const lv = lvMit([ab('A', '01', [pos('a', '0010'), pos('b', '0050'), pos('c', '0030'), pos('d', '0030')]), ab('B', '01')]);
    const p = ozProbleme(lv);
    expect(p.ungeordnet).toEqual(['c']);
    expect(p.dubletten.sort()).toEqual(['A', 'B', 'c', 'd']);
    expect(ozProbleme(lvMit([ab('A', '01', [pos('a', '0010'), pos('b', '0100')])]))).toEqual({ dubletten: [], ungeordnet: [] });
  });

  it('abschnittNeuNummerieren: nur der Inhalt, der Abschnitt behält seine OZ', () => {
    const lv = lvMit([ab('A', '01', [pos('a', '0040'), pos('b', '0007')]), ab('B', '05', [pos('c', '0099')])]);
    const neu = abschnittNeuNummerieren(lv, 'A');
    const [a, b] = neu.elemente as Abschnitt[];
    expect(a.oz).toBe('01');
    expect(a.kinder.map((k) => (k as Position).oz)).toEqual(['0010', '0020']);
    expect((b.kinder[0] as Position).oz).toBe('0099');
  });
});
