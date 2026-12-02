import { describe, expect, it } from 'vitest';
import type { KostenStand } from '@core/model';
import type { Lv, Position } from '../lv/modell';
import { leeresLv } from '../lv/modell';
import { leeresAufmass } from './aufmass';
import { kbAusStand, kbStaende, kgAus, kostenVerfolgung, type LvQuelle } from './kostengruppen';

const position = (id: string, oz: string, extra: Partial<Position> = {}): Position => ({
  id,
  art: 'position',
  oz,
  kurztext: id,
  langtext: [],
  einheit: 'm²',
  menge: 10,
  positionsart: 'normal',
  preise: { '0': { ep: 100 }, '1': { ep: 90 } },
  ...extra,
});
const lv = (elemente: Position[], extra: Partial<Lv> = {}): Lv => ({
  ...leeresLv(),
  bieter: [
    { id: 0, name: 'Kostenansatz' },
    { id: 1, name: 'Firma', nachlass: -10 },
  ],
  elemente,
  ...extra,
});
const quelle = (name: string, l: Lv, gewerkKg?: string, aufmass = leeresAufmass('G1', name)): LvQuelle => ({ gewerk: 'G1', name, lv: l, aufmass, gewerkKg });
const stand = (summen: Record<string, [number, number, number]>, extra: Partial<KostenStand> = {}): KostenStand => ({
  id: 's',
  datum: '2026-05-01',
  stufe: 'berechnung',
  bemerkung: '',
  mengen: {},
  summen,
  gesamtNetto: [0, 1000, 0],
  gesamtBrutto: [0, 1190, 0],
  ...extra,
});

describe('Kosten nach DIN 276', () => {
  it('Kostengruppe aus der Angabe: dreistellig am Anfang, sonst keine', () => {
    expect(kgAus('345')).toBe('345');
    expect(kgAus(' 345 Innenwandbekleidungen')).toBe('345');
    expect(kgAus('330.1')).toBe('330');
    expect(kgAus('3450')).toBe('');
    expect(kgAus('950')).toBe('');
    expect(kgAus(undefined)).toBe('');
  });

  it('Voranschlag, Anschlag (nach Nachlass), Prognose und Gliederung in 1., 2. und 3. Ebene', () => {
    const vergeben = lv([position('a', '0010', { kostengruppe: '334' }), position('b', '0020', { kostengruppe: '335' })], { auftrag: { bieterId: 1 } });
    const offen = lv([position('c', '0010'), position('d', '0020', { kostengruppe: '', positionsart: 'bedarf' })]);
    const v = kostenVerfolgung([quelle('G1/a.aslv', vergeben), quelle('G2/b.aslv', offen, '420')], stand({ '300': [0, 2000, 0], '330': [0, 1500, 0], '400': [0, 900, 0], '700': [0, 500, 0] }));
    const z = (kg: string) => v.zeilen.find((x) => x.kg === kg)!;
    expect(v.zeilen.map((x) => `${x.ebene}:${x.kg}`)).toEqual(['1:300', '2:330', '3:334', '3:335', '1:400', '2:420', '1:700']);
    // 10 m² × 90 € × 0,9 = 810 je Position
    expect([z('334').kv, z('334').ka, z('334').prognose, z('334').kb]).toEqual([1000, 810, 810, null]);
    expect([z('330').ka, z('330').kb, z('330').abweichung]).toEqual([1620, 1500, 120]);
    // nicht gegliederter Rest der KG 300 im Stand (2.000 − 1.500) wird fortgeschrieben
    expect([z('300').prognose, z('300').fortgeschrieben, z('300').abweichung, z('300').nurErsteEbene]).toEqual([2120, 500, 120, false]);
    // nicht vergeben: Prognose = Kostenansatz; Bedarfsposition zählt nicht
    expect([z('420').kv, z('420').ka, z('420').prognose]).toEqual([1000, 0, 1000]);
    // KG 400 steht im Stand nur in der 1. Ebene: Vergleich möglich, aber gekennzeichnet
    expect([z('400').abweichung, z('400').nurErsteEbene]).toEqual([100, true]);
    // KG 700 ohne LV: Prognose aus dem Stand, keine Abweichung (keine scheinbare Einsparung)
    expect([z('700').ohneLv, z('700').prognose, z('700').abweichung]).toEqual([true, 500, null]);
    expect(v.nichtVergeben).toEqual(['G2/b.aslv']);
    expect([v.summe.kb, v.summe.prognose, v.summe.fortgeschrieben, v.summe.abweichung]).toEqual([3400, 3620, 1000, 220]);
  });

  it('ohne Kostengruppe, beauftragte Nachträge, verhandelte Auftragssumme, abgerechnet aus dem Aufmaß, brutto', () => {
    const l = lv([position('a', '0010', { kostengruppe: '334' }), position('n', '0020', { kostengruppe: '334', nachtrag: 1 }), position('x', '0030')], {
      auftrag: { bieterId: 1 },
      nachtraege: [{ nr: 1, titel: 'N1', status: 'beauftragt' }],
    });
    const aufmass = { ...leeresAufmass('G1', 'a'), staende: [{ nr: 1, bezeichnung: '1. AR' }], zeilen: [{ id: 'z', oz: '0010', stand: 1, ansatz: '5' }] };
    const v = kostenVerfolgung([quelle('a', l, undefined, aufmass)], null);
    const z = v.zeilen.find((x) => x.kg === '334')!;
    // Nachtrag gehört zum Anschlag, nicht zum Voranschlag, und ist wie auf dem Tab Auftrag ohne Nachlass (10 × 90)
    expect([z.kv, z.ka, z.abgerechnet, z.prognose]).toEqual([1000, 1710, 405, 1710]);
    expect([v.ohneKg.positionen, v.ohneKg.ka]).toEqual([1, 810]);
    expect(v.summe.kb).toBeNull();
    const verhandelt = kostenVerfolgung([quelle('a', { ...l, auftrag: { bieterId: 1, summeNetto: 1215 } })], null);
    // Hauptauftrag gerechnet 1.620 (a + x) → verhandelt 1.215 = 75 %; der Nachtrag bleibt bei 900
    expect(verhandelt.zeilen.find((x) => x.kg === '334')!.ka).toBe(607.5 + 900);
    // von Hand eingetragener Nachtragsbetrag geht der Summe der Positionen vor
    const vonHand = kostenVerfolgung([quelle('a', { ...l, nachtraege: [{ nr: 1, titel: 'N1', status: 'beauftragt', betrag: 450 }] })], null);
    expect(vonHand.zeilen.find((x) => x.kg === '334')!.ka).toBe(810 + 450);
    // Nachtrag nur mit Betrag: Kostengruppe des Gewerks
    const ohnePos = lv([position('a', '0010')], { auftrag: { bieterId: 1 }, nachtraege: [{ nr: 2, titel: 'N2', status: 'beauftragt', betrag: 300 }] });
    expect(kostenVerfolgung([quelle('b', ohnePos, '345')], null).zeilen.find((x) => x.kg === '345')!.ka).toBe(810 + 300);
    expect(kostenVerfolgung([quelle('a', l)], null, true).zeilen.find((x) => x.kg === '334')!.kv).toBe(1190);
  });

  it('Prognose mindestens das Abgerechnete; Schlussrechnung; Bedarfs- und Wahlpositionen', () => {
    const l = lv(
      [
        position('a', '0010', { kostengruppe: '334' }),
        position('b', '0020', { kostengruppe: '334', positionsart: 'bedarf' }),
        position('g', '0030', { kostengruppe: '334', positionsart: 'grund' }),
        position('w', '0040', { kostengruppe: '334', positionsart: 'wahl', bezug: 'g' }),
      ],
      { auftrag: { bieterId: 1 } },
    );
    const aufmass = (schluss: boolean) => ({
      ...leeresAufmass('G1', 'a'),
      staende: [{ nr: 1, bezeichnung: '1. AR', schluss }],
      zeilen: [
        { id: '1', oz: '0010', stand: 1, ansatz: '12' },
        { id: '2', oz: '0020', stand: 1, ansatz: '2' },
        { id: '3', oz: '0040', stand: 1, ansatz: '1' },
      ],
    });
    const z = (schluss: boolean) => kostenVerfolgung([quelle('a', l, undefined, aufmass(schluss))], null).zeilen.find((x) => x.kg === '334')!;
    // Mehrmenge a: 12 × 81 = 972 > 810; Bedarf b abgerechnet: Auftragswert 810; Grundposition g entfällt, Wahl w mit 810
    expect([z(false).ka, z(false).abgerechnet, z(false).prognose]).toEqual([1620, 972 + 162 + 81, 972 + 810 + 810]);
    // Schlussrechnung: Prognose = abgerechnet
    expect(z(true).prognose).toBe(972 + 162 + 81);
  });

  it('Gruppen der 2. Ebene ohne LV werden aus dem Stand fortgeschrieben', () => {
    const v = kostenVerfolgung(
      [quelle('a', lv([position('a', '0010', { kostengruppe: '334' })], { auftrag: { bieterId: 1 } }))],
      stand({ '300': [0, 1800, 0], '330': [0, 1000, 0], '340': [0, 800, 0] }),
    );
    const z = (kg: string) => v.zeilen.find((x) => x.kg === kg)!;
    expect([z('340').ohneLv, z('340').prognose, z('340').abweichung]).toEqual([true, 800, null]);
    expect([z('330').prognose, z('330').abweichung]).toEqual([810, -190]);
    expect([z('300').prognose, z('300').fortgeschrieben, z('300').abweichung]).toEqual([1610, 800, -190]);
  });

  it('Positionen ohne Kostengruppe neben fortgeschriebenen Gruppen machen die Summe unsicher', () => {
    const l = lv([position('a', '0010')], { auftrag: { bieterId: 1 } });
    expect(kostenVerfolgung([quelle('a', l)], stand({ '400': [0, 900, 0], '440': [0, 900, 0] })).summe.unsicher).toBe(true);
    expect(kostenVerfolgung([quelle('a', l, '440')], stand({ '400': [0, 900, 0], '440': [0, 900, 0] })).summe.unsicher).toBe(false);
  });

  it('fehlerhafte Angaben aus der Projektdatei stören nicht', () => {
    expect(kgAus(42 as unknown as string)).toBe('');
    const kaputt = [
      { id: 'x', datum: 5, summen: {} },
      null,
      { id: 'y', datum: '2026-01-01' },
      stand({ '300': [0, Number.NaN, 0] as [number, number, number], '330': 'x' as unknown as [number, number, number] }),
    ];
    expect(kbStaende(kaputt).map((s) => s.id)).toEqual(['s']);
    const ohneBrutto = { ...stand({ '300': [0, 100, 0] }), gesamtBrutto: undefined } as unknown as KostenStand;
    expect(kbAusStand(ohneBrutto, true).get('300')).toBe(100);
    expect(kbAusStand(kaputt[3] as KostenStand).size).toBe(0);
  });

  it('Stände: Kostenberechnung zuerst, dann die jüngsten; brutto im Verhältnis des Stands', () => {
    const s = [stand({}, { id: '1', stufe: 'schaetzung', datum: '2026-06-01' }), stand({}, { id: '2', datum: '2026-01-01' }), stand({}, { id: '3', stufe: 'anschlag', datum: '2026-07-01' })];
    expect(kbStaende(s).map((x) => x.id)).toEqual(['2', '1', '3']);
    expect(kbAusStand(stand({ '300': [1, 1000, 2], risiko: [0, 5, 0] }), true).get('300')).toBe(1190);
    expect(kbAusStand(stand({ risiko: [0, 5, 0] })).size).toBe(0);
  });
});
