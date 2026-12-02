import { describe, expect, it } from 'vitest';
import type { Abschnitt, LvElement, Position } from './modell';
import { positionsOrt } from './modell';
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
