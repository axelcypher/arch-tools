import { describe, expect, it } from 'vitest';
import { xlsxLesen } from '@core/dokumente/xlsx';
import { rechenMappe } from '@core/dokumente/xlsx';
import { formelBerechnen } from '@core/dokumente/xlsxRechnen';
import type { Lv, Position } from '../lv/modell';
import { leeresLv } from '../lv/modell';
import { lvAlsExcel } from './excel';
import { blattName, xlsxSchreiben } from './xlsxSchreiben';
import { textAlsAbsaetze } from './rtf';

const position = (id: string, oz: string, preise: Position['preise'], extra: Partial<Position> = {}): Position => ({
  id,
  art: 'position',
  oz,
  kurztext: `Text ${id}`,
  langtext: [],
  einheit: 'm²',
  menge: 10,
  positionsart: 'normal',
  preise,
  ...extra,
});
const lv = (): Lv => ({
  ...leeresLv('Fenster <&> Türen'),
  bieter: [
    { id: 0, name: 'Kostenansatz' },
    { id: 1, name: 'Muster Bau', nachlass: -2 },
    { id: 2, name: 'Beispiel GmbH' },
  ],
  elemente: [
    {
      id: 'A',
      art: 'abschnitt',
      oz: '01',
      kurztext: 'Rohbau',
      langtext: [],
      kinder: [
        position('a', '0010', { '0': { ep: 100 }, '1': { ep: 90.5 }, '2': { ep: 95 } }, { langtext: textAlsAbsaetze('Zeile 1\nZeile 2') }),
        position('b', '0020', { '0': { ep: 10 }, '1': { ep: null, pauschal: 50 } }, { positionsart: 'bedarf' }),
      ],
    },
  ],
});

const zelle = (m: ReturnType<typeof xlsxLesen>, blatt: number, r: string) => m.blaetter[blatt].zellen.get(r);

describe('Excel-Export', () => {
  it('LV mit Preisen eines Bieters: Formel für den Gesamtbetrag, Summen mit Nachlass; Preisspiegel als zweites Blatt', () => {
    const m = xlsxLesen(lvAlsExcel(lv(), { bieterId: 1, preisspiegel: true, projekt: 'P99 Musterhaus', stand: '02.12.2026' }));
    expect(m.blaetter.map((b) => b.name)).toEqual(['LV Muster Bau', 'Preisspiegel']);
    expect(zelle(m, 0, 'A1')!.wert).toBe('Leistungsverzeichnis – Muster Bau');
    expect(zelle(m, 0, 'A2')!.wert).toBe('Fenster <&> Türen');
    // Kopf in Zeile 5, Abschnitt 6, Positionen 7 und 8
    expect(zelle(m, 0, 'B5')!.wert).toBe('Kurztext');
    expect(zelle(m, 0, 'A7')!.wert).toBe('01.0010');
    expect(zelle(m, 0, 'F7')!.formel).toBe('ROUND(C7*E7,2)');
    expect(zelle(m, 0, 'F7')!.wert).toBe(905);
    expect(zelle(m, 0, 'F8')!.formel).toBeNull();
    expect(zelle(m, 0, 'F8')!.wert).toBe(50);
    expect(zelle(m, 0, 'G8')!.wert).toBe('Bedarfsposition');
    // Abschnittssumme ohne Bedarfsposition; Nachlass 2 %: 905 → 886,90
    expect(zelle(m, 0, 'F6')!.wert).toBe(905);
    const werte = [...m.blaetter[0].zellen.values()].map((z) => z.wert);
    expect(werte).toContain('Summe netto');
    expect(werte).toContain(886.9);
    // die Formel rechnet nachgerechnet dasselbe wie FABRIO (10 × 90,50)
    const r = rechenMappe(m);
    const blatt = 'LV Muster Bau';
    const quelle = {
      wert: (b: string, z: number, sp: number) => r.get(b)?.get(`${z}:${sp}`)?.wert ?? null,
      zeilenVon: () => [],
      hatBlatt: (b: string) => r.has(b),
      heute: new Date(),
    };
    expect(formelBerechnen(zelle(m, 0, 'F7')!.formel!, blatt, quelle)).toBe(905);
    // Beschriftungen mit deutschem Zahlformat
    expect(werte).toContain('Nachlass 2 %');
    expect(werte).toContain('zzgl. USt 19 %');
    // Preisspiegel: Kostenansatz, Muster, Beispiel
    expect(zelle(m, 1, 'E5')!.wert).toBe('Kostenansatz');
    expect(zelle(m, 1, 'I5')!.wert).toBe('Beispiel GmbH');
    expect(zelle(m, 1, 'I6')!.wert).toBe('EP');
    expect(m.blaetter[1].zusammen).toContainEqual({ z1: 5, s1: 5, z2: 5, s2: 6 });
    expect(zelle(m, 1, 'J8')!.wert).toBe(950);
  });

  it('Langtext als eigene Spalte; ohne Bieter kein Preisspiegel', () => {
    const m = xlsxLesen(lvAlsExcel(lv(), { langtext: true, preisspiegel: true }));
    expect(m.blaetter.map((b) => b.name)).toEqual(['LV', 'Preisspiegel']);
    expect(zelle(m, 0, 'C5')!.wert).toBe('Langtext');
    expect(zelle(m, 0, 'C7')!.wert).toBe('Zeile 1\nZeile 2');
    const ohne = xlsxLesen(lvAlsExcel({ ...lv(), bieter: [{ id: 0, name: 'Kostenansatz' }] }, { preisspiegel: true }));
    expect(ohne.blaetter).toHaveLength(1);
  });

  it('Blattnamen nach den Regeln von Excel, doppelte werden nummeriert', () => {
    expect(blattName('LV: Fenster/Türen [alt]?')).toBe('LV  Fenster Türen  alt');
    const m = xlsxLesen(
      xlsxSchreiben([
        { name: 'A', zeilen: [['x']] },
        { name: 'a', zeilen: [[1]] },
      ]),
    );
    expect(m.blaetter.map((b) => b.name)).toEqual(['A', 'a (2)']);
    expect(blattName("'Angebot'")).toBe('Angebot');
    expect(blattName('history')).toBe('History (Blatt)');
    expect(blattName('?')).toBe('Blatt');
    const lang = 'L'.repeat(40);
    const namen = xlsxLesen(
      xlsxSchreiben([
        { name: lang, zeilen: [['x']] },
        { name: lang, zeilen: [['y']] },
      ]),
    ).blaetter.map((b) => b.name);
    expect(namen[1]).toBe(`${'L'.repeat(27)} (2)`);
    expect(namen.every((n) => n.length <= 31)).toBe(true);
  });
});
