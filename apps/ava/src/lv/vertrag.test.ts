import { describe, expect, it } from 'vitest';
import type { Abschnitt, Lv, Position } from './modell';
import { aendereElement, leeresLv, positionen } from './modell';
import { nachtraegeSetzen, nachtraegeVon, nachtragAbschnittText, nachtragPositionNeu, nachtragPruefung, vertragsAenderung, vertragsPositionen } from './vertrag';

const position = (id: string, oz: string, preise: Position['preise'], extra: Partial<Position> = {}): Position => ({
  id,
  art: 'position',
  oz,
  kurztext: id,
  langtext: [],
  einheit: 'm²',
  menge: 10,
  positionsart: 'normal',
  preise,
  ...extra,
});
const abschnitt = (id: string, oz: string, kinder: Abschnitt['kinder'], kurztext = id): Abschnitt => ({ id, art: 'abschnitt', oz, kurztext, langtext: [], kinder });

const lv = (extra: Partial<Lv> = {}): Lv => ({
  ...leeresLv(),
  bieter: [
    { id: 0, name: 'Kostenansatz' },
    { id: 1, name: 'Muster Bau', nachlass: -2 },
  ],
  elemente: [
    abschnitt('A', '01', [position('a', '0010', { '0': { ep: 100 }, '1': { ep: 90 } }), position('b', '0020', { '0': { ep: 10 }, '1': { ep: 12 } })]),
    abschnitt('N', '02', [position('n1', '0010', { '0': { ep: 40 }, '1': { ep: 50 } }, { nachtrag: 1 }), position('n2', '0020', { '1': { ep: 5 } }, { nachtrag: 2, menge: 4 })], 'Nachtrag 1'),
  ],
  auftrag: { bieterId: 1 },
  nachtraege: [
    { nr: 1, titel: 'Mehrmengen', status: 'beauftragt' },
    { nr: 2, titel: 'Nachtrag 2', status: 'angeboten' },
  ],
  ...extra,
});

const setze = (l: Lv, id: string, patch: Partial<Position>): Lv => ({ ...l, elemente: aendereElement(l.elemente, id, (e) => ({ ...(e as Position), ...patch })) });

describe('Auftrags-LV festschreiben', () => {
  it('zum Vertrag gehören Auftrag und beauftragte Nachträge; ohne Vergabe nichts', () => {
    expect([...vertragsPositionen(lv())].sort()).toEqual(['a', 'b', 'n1']);
    expect(vertragsPositionen(lv({ auftrag: null })).size).toBe(0);
  });

  it('weist Änderungen an beauftragten Positionen ab, lässt den Rest zu', () => {
    const alt = lv();
    expect(vertragsAenderung(alt, setze(alt, 'a', { menge: 11 }))).toBe(
      'Die LV-Menge (Vordersatz) der Position 01.0010 gehört zum Auftrag – abweichende Mengen werden im Aufmaß abgerechnet (§ 2 Abs. 3 VOB/B)',
    );
    expect(vertragsAenderung(alt, setze(alt, 'a', { kurztext: 'anders' }))).toContain('Der Kurztext');
    expect(vertragsAenderung(alt, setze(alt, 'a', { preise: { '0': { ep: 100 }, '1': { ep: 91 } } }))).toContain('Preis des Auftragnehmers');
    expect(vertragsAenderung(alt, setze(alt, 'a', { oz: '0015' }))).toContain('Die Ordnungszahl');
    expect(vertragsAenderung(alt, setze(alt, 'n1', { einheit: 'm' }))).toContain('Position 02.0010');
    expect(vertragsAenderung(alt, { ...alt, elemente: [alt.elemente[1]] })).toContain('lässt sich nicht entfernen');
    expect(vertragsAenderung(alt, { ...alt, bieter: alt.bieter.map((b) => (b.id === 1 ? { ...b, nachlass: -3 } : b)) })).toContain('Nachlass');
    // frei: Kostenansatz, Kostengruppe, angebotener Nachtrag, Kopf
    expect(vertragsAenderung(alt, setze(alt, 'a', { preise: { '0': { ep: 1 }, '1': { ep: 90 } }, kostengruppe: '334' }))).toBeNull();
    expect(vertragsAenderung(alt, setze(alt, 'n2', { menge: 5, preise: { '1': { ep: 6 } } }))).toBeNull();
    expect(vertragsAenderung(alt, { ...alt, kopf: { ...alt.kopf, bezeichnung: 'neu' } })).toBeNull();
    // Vergabe zurücknehmen oder an einen anderen vermerken ist ein bewusster Schritt
    expect(vertragsAenderung(alt, { ...setze(alt, 'a', { menge: 1 }), auftrag: null })).toBeNull();
    expect(vertragsAenderung(alt, { ...setze(alt, 'a', { menge: 1 }), auftrag: { bieterId: 0 } })).toBeNull();
    // ohne Vergabe gilt nichts
    expect(vertragsAenderung(lv({ auftrag: null }), setze(lv({ auftrag: null }), 'a', { menge: 1 }))).toBeNull();
  });

  it('neue Leistungen nur als Nachtrag', () => {
    const alt = lv();
    const mit = (p: Position): Lv => ({ ...alt, elemente: [...alt.elemente, p] });
    expect(vertragsAenderung(alt, mit(position('x', '0030', {})))).toBe('Neue Leistungen kommen über einen Nachtrag hinzu');
    expect(vertragsAenderung(alt, mit(position('x', '0030', {}, { nachtrag: 2 })))).toBeNull();
  });

  it('neue Nachtragsposition: in den Abschnitt des Nachtrags, sonst neuer Abschnitt am Ende', () => {
    const l = lv();
    const r = nachtragPositionNeu(l, { nr: 1, titel: 'Mehrmengen' });
    const n = positionen(r.lv).find((p) => p.pos.id === r.id)!;
    expect(n.pfad.map((a) => a.id)).toEqual(['N']);
    expect([n.pos.oz, n.pos.nachtrag]).toEqual(['0030', 1]);
    expect(vertragsAenderung(l, r.lv)).toBeNull();
    const r3 = nachtragPositionNeu(l, { nr: 3, titel: 'Fenster' });
    const a3 = r3.lv.elemente[r3.lv.elemente.length - 1] as Abschnitt;
    expect([a3.oz, a3.kurztext, a3.kinder.length]).toEqual(['03', 'Nachtrag 3: Fenster', 1]);
    expect(nachtragAbschnittText({ nr: 4, titel: 'Nachtrag 4' })).toBe('Nachtrag 4');
    // LV ohne Abschnitte: Position ans Ende
    const flach = lv({ elemente: [position('a', '0010', {})] });
    const rf = nachtragPositionNeu(flach, { nr: 1, titel: '' });
    expect(rf.lv.elemente.map((e) => (e as Position).oz)).toEqual(['0010', '0020']);
  });

  it('Nachtragsprüfung: Angebot gegen geprüfte Preise, Positionen ohne Prüfung gezählt', () => {
    const p1 = nachtragPruefung(lv(), 1);
    expect([p1.angebot, p1.geprueft, p1.ohnePruefung]).toEqual([500, 400, 0]);
    const p2 = nachtragPruefung(lv(), 2);
    expect([p2.angebot, p2.geprueft, p2.ohnePruefung]).toEqual([20, 0, 1]);
    expect(p2.zeilen[0]).toMatchObject({ oz: '02.0020', epAngebot: 5, epGeprueft: null });
    expect(nachtragPruefung(lv({ auftrag: null }), 1).angebot).toBe(0);
  });

  it('Nachträge einer .aslv in der Projektdatei: lesen, schreiben, leere Liste entfernt den Eintrag', () => {
    const roh = [{ gewerk: 'G1', lv: 'a.aslv', nachtraege: [{ nr: 1, titel: 'x', status: 'beauftragt' }, { nr: 'kaputt' }], zukunft: 1 }, 'kaputt'];
    expect(nachtraegeVon(roh, 'G1', 'a.aslv')).toEqual([{ nr: 1, titel: 'x', status: 'beauftragt' }]);
    expect(nachtraegeVon(undefined, 'G1', 'a.aslv')).toEqual([]);
    const neu = nachtraegeSetzen(roh, 'G1', 'a.aslv', [{ nr: 2, titel: 'y', status: 'angeboten' }]);
    expect(neu[0]).toMatchObject({ zukunft: 1, nachtraege: [{ nr: 2 }] });
    expect(nachtraegeSetzen(neu, 'G2', 'b.aslv', [{ nr: 1, titel: 'z', status: 'angeboten' }])).toHaveLength(3);
    expect(nachtraegeSetzen(roh, 'G1', 'a.aslv', [])).toEqual(['kaputt']);
  });
});
