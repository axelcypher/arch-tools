import { describe, expect, it } from 'vitest';
import type { Lv, Position } from './modell';
import { leeresLv } from './modell';
import { begruendungVorschlag, leereVergabe, pruefung, vergabeBieterSetzen, vergabeSetzen, vergabeVon, vorschlagBieter, VERSPAETET, mitAuftrag, nachFrist } from './vergabe';

const position = (id: string, oz: string, preise: Position['preise']): Position => ({ id, art: 'position', oz, kurztext: id, langtext: [], einheit: 'm²', menge: 10, positionsart: 'normal', preise });
const lv = (extra: Partial<Lv> = {}): Lv => ({
  ...leeresLv(),
  kopf: { ...leeresLv().kopf, mwst: 19, eroeffnung: '2026-03-12T10:00' },
  bieter: [
    { id: 0, name: 'Kostenansatz' },
    { id: 1, name: 'Muster Bau', nachlass: -2 },
    { id: 2, name: 'Beispiel GmbH' },
    { id: 3, name: 'Lücke AG' },
  ],
  elemente: [position('a', '0010', { '0': { ep: 100 }, '1': { ep: 90 }, '2': { ep: 95 }, '3': { ep: 50 } }), position('b', '0020', { '0': { ep: 10 }, '1': { ep: 10 }, '2': { ep: 8 } })],
  ...extra,
});

describe('Vergabe', () => {
  it('liest nur gültige Angaben und schreibt, ohne Fremdes zu verlieren', () => {
    const roh = [
      {
        gewerk: 'G1',
        lv: 'a.aslv',
        termin: { ort: 'Büro', verschlossen: 'ja' },
        bieter: [{ bieterId: 1, endbetrag: 1000, eingang: 5 }, { name: 'ohne Nummer' }],
        vorschlag: { bieterId: 'x' },
        zukunft: 1,
      },
      'kaputt',
    ];
    const v = vergabeVon(roh, 'G1', 'a.aslv');
    expect(v.termin).toEqual({ ort: 'Büro' });
    expect(v.bieter).toEqual([{ bieterId: 1, endbetrag: 1000 }]);
    expect(v.vorschlag).toBeUndefined();
    const neu = vergabeSetzen(roh, { ...v, termin: { ...v.termin, leitung: 'Max Muster' } });
    expect(neu).toHaveLength(2);
    expect(neu[0]).toMatchObject({ zukunft: 1, termin: { ort: 'Büro', leitung: 'Max Muster' } });
    // ohne Angaben fällt der Eintrag weg – außer er hält Unbekanntes
    expect(vergabeSetzen([{ gewerk: 'G1', lv: 'a.aslv', termin: { ort: 'x' }, bieter: [] }, 'kaputt'], leereVergabe('G1', 'a.aslv'))).toEqual(['kaputt']);
    expect(vergabeSetzen(neu, leereVergabe('G1', 'a.aslv'))).toHaveLength(2);
    expect(vergabeVon(undefined, 'G1', 'x')).toEqual(leereVergabe('G1', 'x'));
  });

  it('Angaben je Bieter: anlegen, ändern, leere Felder entfernen', () => {
    let v = vergabeBieterSetzen(leereVergabe('G1', 'a'), 2, 'Beispiel GmbH', { endbetrag: 1200 });
    v = vergabeBieterSetzen(v, 1, 'Muster Bau', { nebenangebote: 1 });
    expect(v.bieter.map((b) => b.bieterId)).toEqual([1, 2]);
    v = vergabeBieterSetzen(v, 2, 'Beispiel GmbH', { endbetrag: undefined });
    expect(v.bieter.map((b) => b.bieterId)).toEqual([1]);
  });

  it('rechnerische Prüfung: Differenz zum genannten Endbetrag, Rang laut Öffnung und geprüft, verspätet, unvollständig', () => {
    const l = lv();
    // gerechnet brutto vor Nachlass: Muster 1.000 × 1,19 = 1.190; Beispiel 1.030 × 1,19 = 1.225,70; Lücke 500 × 1,19 = 595
    const v = {
      ...leereVergabe('G1', 'a'),
      bieter: [
        { bieterId: 1, endbetrag: 1190, eingang: '2026-03-12T09:30' },
        { bieterId: 2, endbetrag: 1100, eingang: '2026-03-12T10:05' },
        { bieterId: 3, endbetrag: 595, eingang: '2026-03-11' },
      ],
    };
    const z = pruefung(l, v);
    const m = z.find((x) => x.id === 1)!;
    const b = z.find((x) => x.id === 2)!;
    const lu = z.find((x) => x.id === 3)!;
    expect([m.gerechnet, m.differenz, m.nachlass, m.brutto]).toEqual([1190, 0, 2, 1166.2]);
    expect([b.gerechnet, b.differenz, b.verspaetet]).toEqual([1225.7, -125.7, true]);
    expect(b.hinweise[0]).toEqual(VERSPAETET);
    expect(b.hinweise.some((h) => h.text.includes('§ 16c Abs. 2 Nr. 1'))).toBe(true);
    // verspätete Angebote werden nicht verlesen und bekommen keinen Rang; geprüft steht das unvollständige hinten
    expect(z.map((x) => x.rangLaut)).toEqual([2, null, 1]);
    expect(z.map((x) => x.rang?.rang ?? null)).toEqual([1, null, 2]);
    expect(lu.hinweise.map((h) => h.kurz)).toEqual(['unvollständig (1 fehlender Preis)']);
    // Vorschlag: günstigstes vollständiges, rechtzeitiges Angebot
    expect(vorschlagBieter(z, v)).toBe(1);
    expect(vorschlagBieter(z, { ...v, vorschlag: { bieterId: 3, begruendung: '' } })).toBe(3);
    // ein gespeicherter Vorschlag ohne Rang (verspätet, nicht gewertet) fällt auf die Vorgabe zurück
    expect(vorschlagBieter(z, { ...v, vorschlag: { bieterId: 2, begruendung: '' } })).toBe(1);
    const zAus = pruefung(lv({ bieter: lv().bieter.map((x) => (x.id === 1 ? { ...x, ausgeschlossen: true } : x)) }), v);
    expect(vorschlagBieter(zAus, { ...v, vorschlag: { bieterId: 1, begruendung: '' } })).toBeNull();
    // Vorlage mit Lücken: nur die rechnerische Prüfung ist erledigt
    expect(begruendungVorschlag(z, 1)).toContain('Muster Bau');
    expect(begruendungVorschlag(z, 1)).toContain('Zuverlässigkeit): …');
  });

  it('Eingang ohne Uhrzeit ist nur am Tag nach dem Termin verspätet; ohne Termin nie', () => {
    const v = (eingang: string) => ({ ...leereVergabe('G1', 'a'), bieter: [{ bieterId: 1, eingang }] });
    expect(pruefung(lv(), v('2026-03-12'))[0].verspaetet).toBe(false);
    expect(pruefung(lv(), v('2026-03-13'))[0].verspaetet).toBe(true);
    expect(pruefung(lv({ kopf: { ...leeresLv().kopf, mwst: 19 } }), v('2030-01-01T00:00'))[0].verspaetet).toBe(false);
    // Frist ohne Uhrzeit: nach Tagen
    expect(nachFrist('2026-03-12T18:00', '2026-03-12')).toBe(false);
    expect(nachFrist('2026-03-13T08:00', '2026-03-12')).toBe(true);
  });

  it('Angaben eines früheren Bieters mit derselben Nummer werden gemeldet; unbekannte Schlüssel bleiben beim Schreiben', () => {
    const v = { ...leereVergabe('G1', 'a'), bieter: [{ bieterId: 1, name: 'Alte Firma', endbetrag: 1190 }] };
    expect(pruefung(lv(), v)[0].hinweise.map((h) => h.kurz)).toEqual(['Angaben prüfen']);
    const roh = [
      { gewerk: 'G1', lv: 'a', termin: { ort: 'Büro', neu: 1 }, bieter: [{ bieterId: 1, endbetrag: 5, zukunft: 'x' }, { kaputt: true }], vorschlag: { bieterId: 1, begruendung: '', extra: 2 } },
    ];
    const gelesen = vergabeVon(roh, 'G1', 'a');
    const neu = vergabeSetzen(roh, { ...gelesen, termin: {}, bieter: [{ bieterId: 1, endbetrag: 6 }] })[0] as Record<string, unknown>;
    expect(neu.termin).toEqual({ neu: 1 });
    expect(neu.bieter).toEqual([{ bieterId: 1, endbetrag: 6, zukunft: 'x' }, { kaputt: true }]);
    expect(neu.vorschlag).toEqual({ bieterId: 1, begruendung: '', extra: 2 });
  });

  it('Vergabe vermerken: im eigenen Format mit Datum, in der .aslv ohne', () => {
    expect(mitAuftrag(lv(), 2, false).auftrag).toMatchObject({ bieterId: 2, datum: expect.any(String) });
    expect(mitAuftrag(lv(), 2, true).auftrag).toEqual({ bieterId: 2 });
  });
});
