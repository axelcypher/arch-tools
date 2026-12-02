import { describe, expect, it } from 'vitest';
import { istRechnung, rechenausdruck } from './ausdruck';

describe('rechenausdruck', () => {
  it('rechnet Mengenansätze in deutscher Schreibweise', () => {
    expect(rechenausdruck('3,5*2,4+1,2')).toBeCloseTo(9.6);
    expect(rechenausdruck('2 x 4,5')).toBe(9);
    expect(rechenausdruck('2×4,5')).toBe(9);
    expect(rechenausdruck('(12-1,5)/2')).toBe(5.25);
    expect(rechenausdruck('=10:4')).toBe(2.5);
    expect(rechenausdruck('1.234,5 + 0,5')).toBe(1235);
    expect(rechenausdruck('-2*3')).toBe(-6);
    expect(rechenausdruck('2 − 0,5')).toBe(1.5);
  });
  it('nimmt einfache Zahlen', () => {
    expect(rechenausdruck('12,5')).toBe(12.5);
  });
  it('lehnt Ungültiges ab', () => {
    expect(rechenausdruck('3*')).toBeNull();
    expect(rechenausdruck('(2+3')).toBeNull();
    expect(rechenausdruck('2/0')).toBeNull();
    expect(rechenausdruck('abc')).toBeNull();
    expect(rechenausdruck('2+alert(1)')).toBeNull();
    expect(rechenausdruck('')).toBeNull();
  });
  it('erkennt, ob gerechnet wird', () => {
    expect(istRechnung('3*2')).toBe(true);
    expect(istRechnung('=5')).toBe(true);
    expect(istRechnung('-5')).toBe(false);
    expect(istRechnung('1.234,5')).toBe(false);
  });
});
