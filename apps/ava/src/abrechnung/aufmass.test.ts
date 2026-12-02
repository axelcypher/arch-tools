import { describe, expect, it } from 'vitest';
import type { Abschnitt, Lv, LvElement, Position } from '../lv/modell';
import { leeresLv } from '../lv/modell';
import type { Aufmass } from './aufmass';
import {
  abrechnung,
  abrechnungsSumme,
  aufmassSetzen,
  aufmassVon,
  aufmassZuordnen,
  mengenUebernehmen,
  ozSchluessel,
  pruefVorschlagAusAufmass,
  verwaisteAufmasse,
  zeilenMenge,
  zeilenOhnePosition,
} from './aufmass';

const position = (id: string, oz: string, extra: Partial<Position> = {}): Position => ({
  id,
  art: 'position',
  oz,
  kurztext: id,
  langtext: [],
  einheit: 'm²',
  menge: 100,
  positionsart: 'normal',
  preise: { '0': { ep: 10 }, '1': { ep: 12 } },
  ...extra,
});
const abschnitt = (id: string, oz: string, kinder: LvElement[]): Abschnitt => ({ id, art: 'abschnitt', oz, kurztext: id, langtext: [], kinder });
const lvMit = (extra: Partial<Lv> = {}): Lv => ({
  ...leeresLv(),
  bieter: [
    { id: 0, name: 'Kostenansatz' },
    { id: 1, name: 'Firma A', nachlass: -2 },
  ],
  elemente: [
    abschnitt('A', '01', [
      position('putz', '0010'),
      position('psch', '0020', { menge: 1, einheit: 'psch', preise: { '1': { ep: null, pauschal: 5000 } } }),
      position('bedarf', '0030', { positionsart: 'bedarf', menge: 10 }),
    ]),
  ],
  ...extra,
});
const zeile = (oz: string, stand: number, ansatz: string, id = `${oz}-${stand}-${ansatz}`) => ({ id, oz, stand, ansatz });
const aufmass = (
  zeilen: Aufmass['zeilen'],
  staende: Aufmass['staende'] = [
    { nr: 1, bezeichnung: '1. AR' },
    { nr: 2, bezeichnung: '2. AR' },
  ],
): Aufmass => ({ gewerk: 'G1', lv: 'G1/lv.aslv', staende, zeilen });

describe('Aufmaß', () => {
  it('Zeilen rechnen den Ansatz; leer oder ungültig zählt nicht', () => {
    expect(zeilenMenge('2 × 3,50 × 2,75')).toBe(19.25);
    expect(zeilenMenge('-1,01*2,135')).toBe(-2.156);
    expect(zeilenMenge('(4,20 + 3,10) * 2')).toBe(14.6);
    expect(zeilenMenge('12,5')).toBe(12.5);
    expect(zeilenMenge('')).toBeNull();
    expect(zeilenMenge('3 Stück')).toBeNull();
  });

  it('OZ ohne führende Nullen vergleichen', () => {
    expect(ozSchluessel('01.0010')).toBe(ozSchluessel('1.10'));
    expect(ozSchluessel('01.0010')).not.toBe(ozSchluessel('01.0100'));
  });

  it('kumuliert je Stand: bisher, dieser, gesamt und Betrag mit dem Preis des Auftragnehmers', () => {
    const lv = lvMit({ auftrag: { bieterId: 1 } });
    const a = aufmass([zeile('01.0010', 1, '40'), zeile('1.10', 2, '30 + 2,5'), zeile('01.0010', 2, '-2,5'), zeile('01.0010', 0, '99')]);
    const z = abrechnung(lv, a, 2).find((x) => x.pos.id === 'putz')!;
    expect([z.bisher, z.dieser, z.gesamt, z.ep, z.betrag, z.betragBisher, z.ermittelt]).toEqual([40, 30, 70, 12, 840, 480, 99]);
    expect(z.abweichung).toBeCloseTo(-0.3);
    // Abschlag: weniger als die LV-Menge ist normal
    expect(z.ueberSchwelle).toBe(false);
    const s = abrechnungsSumme(abrechnung(lv, a, 2));
    expect([s.bisher, s.dieser, s.gesamt]).toEqual([480, 360, 840]);
  });

  it('10-%-Schwelle (§ 2 Abs. 3 VOB/B): Mehrmengen immer, Mindermengen nur in der Schlussrechnung und nur bei zählenden Positionen', () => {
    const lv = lvMit({ auftrag: { bieterId: 1 } });
    const mehr = abrechnung(lv, aufmass([zeile('01.0010', 1, '110,5')]), 1).find((x) => x.pos.id === 'putz')!;
    expect(mehr.ueberSchwelle).toBe(true);
    const genau = abrechnung(lv, aufmass([zeile('01.0010', 1, '110')]), 1).find((x) => x.pos.id === 'putz')!;
    expect(genau.ueberSchwelle).toBe(false);
    const schluss = aufmass([zeile('01.0010', 1, '85')], [{ nr: 1, bezeichnung: 'SR', schluss: true }]);
    const z = abrechnung(lv, schluss, 1);
    expect(z.find((x) => x.pos.id === 'putz')!.ueberSchwelle).toBe(true);
    // Bedarfsposition ohne Aufmaß: entfällt einfach, keine Mindermenge
    expect(z.find((x) => x.pos.id === 'bedarf')!.ueberSchwelle).toBe(false);
  });

  it('Pauschale anteilig zur LV-Menge, fehlende Preise und Bedarfspositionen werden gezählt', () => {
    const lv = lvMit({ auftrag: { bieterId: 1 } });
    const a = aufmass([zeile('01.0020', 1, '0,4'), zeile('01.0030', 1, '3')]);
    const z = abrechnung(lv, a, 1);
    expect(z.find((x) => x.pos.id === 'psch')!.betrag).toBe(2000);
    const s = abrechnungsSumme(z);
    expect(s.gesamt).toBe(2036);
    expect(s.bedarfOderWahl).toBe(1);
    const ohne = abrechnungsSumme(abrechnung({ ...lv, elemente: [position('x', '0010', { preise: {} })] }, aufmass([zeile('0010', 1, '5')]), 1));
    expect([ohne.ohnePreis, ohne.gesamt]).toEqual([1, 0]);
  });

  it('Stand 0 (Mengenermittlung) hat keinen Betrag; Mengen lassen sich als LV-Mengen übernehmen', () => {
    const lv = lvMit();
    const a = aufmass([zeile('01.0010', 0, '2 * 60,25'), zeile('01.0030', 0, '10'), zeile('01.0010', 1, '5')]);
    const z = abrechnung(lv, a, 0).find((x) => x.pos.id === 'putz')!;
    expect([z.gesamt, z.betrag]).toEqual([120.5, null]);
    const r = mengenUebernehmen(lv, a);
    // „bedarf“ hat schon 10
    expect(r.anzahl).toBe(1);
    expect(((r.lv.elemente[0] as Abschnitt).kinder[0] as Position).menge).toBe(120.5);
    expect(mengenUebernehmen(r.lv, a).lv).toBe(r.lv);
  });

  it('Zeilen ohne passende Position und Vorschlag für die Rechnungsprüfung', () => {
    const lv = lvMit({ auftrag: { bieterId: 1 } });
    const a = aufmass([zeile('01.0010', 1, '10'), zeile('01.0010', 2, '5'), zeile('09.9999', 1, '1')]);
    expect(zeilenOhnePosition(lv, a).map((z) => z.oz)).toEqual(['09.9999']);
    const v = pruefVorschlagAusAufmass(lv, a)!;
    expect([v.stand.nr, v.netto, v.nachlassProzent]).toEqual([2, 180, 2]);
    expect(pruefVorschlagAusAufmass({ ...lv, auftrag: null }, a)).toBeNull();
  });

  it('Lesen und Schreiben in der Projektdatei: je Gewerk und LV-Datei; fremde Einträge bleiben, leeres Aufmaß wird entfernt', () => {
    const fremd = { gewerk: 'G2', lv: 'x.oalv', staende: [], zeilen: [zeile('1', 1, '1')] };
    const a = aufmass([zeile('01.0010', 1, '1')]);
    const liste = aufmassSetzen([fremd], a);
    expect(liste).toHaveLength(2);
    expect(aufmassVon(liste, 'G1', 'G1/lv.aslv').zeilen).toHaveLength(1);
    expect(aufmassVon(liste, 'G1', 'anders.aslv').zeilen).toEqual([]);
    expect(aufmassVon('kaputt', 'G1', 'G1/lv.aslv').staende).toEqual([]);
    expect(aufmassSetzen(liste, { ...a, zeilen: [], staende: [] })).toEqual([fremd]);
  });

  it('Pauschale: höchstens 100 % (§ 2 Abs. 7 VOB/B), nicht in der 10-%-Schwelle; offen in der Schlussrechnung', () => {
    const lv = lvMit({ auftrag: { bieterId: 1 } });
    const ueber = abrechnung(lv, aufmass([zeile('01.0020', 1, '1,2')]), 1).find((x) => x.pos.id === 'psch')!;
    expect([ueber.betrag, ueber.ueberPauschale, ueber.ueberSchwelle]).toEqual([5000, true, false]);
    const schluss = abrechnung(lv, aufmass([zeile('01.0020', 1, '0,4')], [{ nr: 1, bezeichnung: 'SR', schluss: true }]), 1).find((x) => x.pos.id === 'psch')!;
    expect([schluss.betrag, schluss.ueberSchwelle, schluss.pauschaleOffen]).toEqual([2000, false, true]);
    expect(abrechnungsSumme(abrechnung(lv, aufmass([zeile('01.0020', 1, '1,2')]), 1)).pauschalen).toBe(1);
  });

  it('Grundposition, deren Wahlposition abgerechnet wird, ist keine Mindermenge', () => {
    const lv: Lv = {
      ...lvMit({ auftrag: { bieterId: 1 } }),
      elemente: [position('grund', '0010', { positionsart: 'grund' }), position('wahl', '0020', { positionsart: 'wahl', bezug: 'grund' }), position('normal', '0030')],
    };
    const z = abrechnung(lv, aufmass([zeile('0020', 1, '100'), zeile('0030', 1, '50')], [{ nr: 1, bezeichnung: 'SR', schluss: true }]), 1);
    expect(z.map((x) => [x.pos.id, x.ueberSchwelle])).toEqual([
      ['grund', false],
      ['wahl', false],
      ['normal', true],
    ]);
  });

  it('Vorschlag folgt der geprüften Rechnung: Abschlag Nr. n → Stand n, Schlussrechnung → gekennzeichneter Stand; Hinweise', () => {
    const lv = lvMit({ auftrag: { bieterId: 1 } });
    const a = aufmass(
      [zeile('01.0010', 1, '10'), zeile('01.0010', 2, '5'), zeile('01.0010', 3, '5'), zeile('01.0030', 1, '1')],
      [
        { nr: 1, bezeichnung: '1. AR' },
        { nr: 2, bezeichnung: '2. AR' },
        { nr: 3, bezeichnung: '3. AR' },
      ],
    );
    expect(pruefVorschlagAusAufmass(lv, a, { typ: 'abschlag', lfd: 2 })!.netto).toBe(192);
    expect(pruefVorschlagAusAufmass(lv, a, { typ: 'abschlag', lfd: 9 })!.stand.nr).toBe(3);
    const schluss = pruefVorschlagAusAufmass(lv, a, { typ: 'schluss' })!;
    expect([schluss.stand.nr, schluss.schlussOhneKennzeichen, schluss.summe.bedarfOderWahl]).toEqual([3, true, 1]);
    const mitKennzeichen = { ...a, staende: a.staende.map((s) => (s.nr === 2 ? { ...s, schluss: true } : s)) };
    expect(pruefVorschlagAusAufmass(lv, mitKennzeichen, { typ: 'schluss' })).toMatchObject({ stand: { nr: 2 }, schlussOhneKennzeichen: false });
  });

  it('kaputte Einträge: werden nicht gelesen, überstehen aber das Schreiben', () => {
    const roh = [{ gewerk: 'G1', lv: 'G1/lv.aslv', staende: [{ nr: 1, bezeichnung: '1. AR' }, { nr: 'x' }], zeilen: [zeile('01.0010', 1, '2'), { id: 'k', oz: '01.0010', stand: 1 }, null] }];
    const a = aufmassVon(roh, 'G1', 'G1/lv.aslv');
    expect([a.staende.length, a.zeilen.length]).toEqual([1, 1]);
    expect(abrechnung(lvMit(), a, 1).find((x) => x.pos.id === 'putz')!.gesamt).toBe(2);
    const neu = aufmassSetzen(roh, { ...a, zeilen: [...a.zeilen, zeile('01.0020', 1, '1')] });
    expect(neu[0].zeilen).toHaveLength(4);
    expect(neu[0].staende).toHaveLength(2);
  });

  it('Aufmaß einer verschwundenen LV-Datei finden und dem offenen LV zuordnen', () => {
    const alt = { gewerk: 'G1', lv: 'G1/alt.aslv', staende: [], zeilen: [zeile('01.0010', 1, '1')] };
    const liste = [alt, { gewerk: 'G2', lv: 'G2/x.aslv', staende: [], zeilen: [zeile('1', 1, '1')] }];
    expect(verwaisteAufmasse(liste, 'G1', ['G1/neu.aslv']).map((x) => x.lv)).toEqual(['G1/alt.aslv']);
    const neu = aufmassZuordnen(liste, 'G1', 'G1/alt.aslv', 'G1/neu.aslv');
    expect(aufmassVon(neu, 'G1', 'G1/neu.aslv').zeilen).toHaveLength(1);
    // das offene LV hat schon ein Aufmaß: nichts ändern
    expect(aufmassZuordnen([...liste, { ...alt, lv: 'G1/neu.aslv' }], 'G1', 'G1/alt.aslv', 'G1/neu.aslv')).toHaveLength(3);
  });
});
