import { describe, expect, it } from 'vitest';
import { abschnittAus, abschnittVon, aenderungAnwenden, alsAngaben, ansichtVon, ausnahmenAnwenden, formularVerweiseUmbenennen, fuellstand, formularStatus } from './antrag';
import type { Ausnahme } from './ausnahmen';
import { ausnahmeAus, ausnahmeGesetzt, ausnahmenAnzahl, ausnahmenAus, ausnahmenFuer, GRUND_MAX, tagText } from './ausnahmen';
import type { Abschnitt, Feld } from './forma/felder';
import { einheiten, formularKontext, gruppeBilden, leeresProfil } from './profil';
import { abschnittStand, ausgenommeneAngaben, naechsteOffene, offeneAngaben } from './pruefliste';

/** Feld an einer Stelle auf dem Papier (nur was die Zählung braucht) – erfundene Testdaten */
const feld = (name: string, art: 'text' | 'kreuz', y: number, x = 0): Feld =>
  ({ schluessel: `0:${name}`, seite: 0, name, art, beschriftung: name, abschnitt: 'A', kasten: { x, y, b: 20, h: 14 }, einzeilig: true, original: '' }) as unknown as Feld;

const name = feld('Name', 'text', 0);
const telefon = feld('Telefon', 'text', 20);
const mail = feld('Mail', 'text', 40);
const flurstueck = feld('Flurstück', 'text', 60);
const abschnitt: Abschnitt = { titel: 'A', felder: [name, telefon, mail, flurstueck], rahmen: null };

const werte: Record<string, string | boolean> = { '0:Name': 'Muster' };
const wert = (f: Feld) => werte[f.schluessel] ?? (f.art === 'kreuz' ? false : '');
const verzicht: Ausnahme = { grund: 'Verzicht nach Abstimmung mit der Bauaufsicht Musterstadt am 02.12.2026', am: '2026-12-02', titel: 'Flurstück' };

describe('Ausnahmen lesen und setzen', () => {
  it('ohne Begründung oder gültigen Tag keine Ausnahme; Begründung gekürzt und getrimmt', () => {
    expect(ausnahmeAus({ grund: '  ', am: '2026-12-02' })).toBeNull();
    expect(ausnahmeAus({ grund: 'x', am: '02.12.2026' })).toBeNull();
    expect(ausnahmeAus(null)).toBeNull();
    expect(ausnahmeAus({ grund: ' Bauamt ', am: '2026-12-02', titel: '' })).toEqual({ grund: 'Bauamt', am: '2026-12-02' });
    expect(ausnahmeAus({ grund: 'x'.repeat(GRUND_MAX + 50), am: '2026-12-02' })!.grund).toHaveLength(GRUND_MAX);
  });

  it('ausnahmenAus verwirft Ungültiges und leere Formulare', () => {
    expect(ausnahmenAus({ 'a.frmsjf': { '0:X': verzicht, '0:Y': { grund: '' } }, 'b.frmsjf': { '0:Z': 1 }, c: [] })).toEqual({ 'a.frmsjf': { '0:X': verzicht } });
    expect(ausnahmenAus('kaputt')).toEqual({});
  });

  it('setzen und zurücknehmen; leere Formulare entfallen; Schlüssel ohne Groß-/Kleinschreibung', () => {
    const a = ausnahmeGesetzt(undefined, '001-Bauantrag.frmsjf', '0:Flurstück', verzicht);
    expect(ausnahmenAnzahl(a)).toBe(1);
    expect(ausnahmenFuer(a, '001-BAUANTRAG.frmsjf')).toEqual({ '0:Flurstück': verzicht });
    expect(ausnahmeGesetzt(a, '001-Bauantrag.frmsjf', '0:Flurstück', null)).toEqual({});
    expect(tagText('2026-12-02')).toBe('02.12.2026');
  });
});

describe('Ausnahmen in der Zählung', () => {
  const k = (ausnahmen?: Record<string, Ausnahme>) => formularKontext({}, abschnitt.felder, wert, ausnahmen);

  it('eine ausgenommene Angabe zählt nicht, ist aber gekennzeichnet', () => {
    const e = einheiten(abschnitt, leeresProfil(), k({ '0:Flurstück': verzicht }));
    expect(e.find((x) => x.id === '0:Flurstück')?.ausgenommen).toEqual(verzicht);
    const st = abschnittStand(abschnitt, leeresProfil(), k({ '0:Flurstück': verzicht }), wert);
    expect([st.gefuellt, st.gesamt, st.ausgenommen, st.erforderlich]).toEqual([1, 3, 1, true]);
    expect(abschnittStand(abschnitt, leeresProfil(), k(), wert).ausgenommen).toBe(0);
  });

  it('eine Gruppe lässt sich als Ganzes ausnehmen (Kennung g:<Gruppe>)', () => {
    const p = gruppeBilden(leeresProfil(), ['0:Telefon', '0:Mail']);
    const st = abschnittStand(abschnitt, p, k({ 'g:g1': verzicht }), wert);
    expect([st.gefuellt, st.gesamt, st.ausgenommen]).toEqual([1, 2, 1]);
  });

  it('sind alle Angaben ausgenommen, bleibt der Abschnitt erforderlich (er entfällt nicht)', () => {
    const alle = Object.fromEntries(abschnitt.felder.map((f) => [f.schluessel, verzicht]));
    const st = abschnittStand(abschnitt, leeresProfil(), k(alle), wert);
    expect([st.gesamt, st.ausgenommen, st.erforderlich]).toEqual([0, 4, true]);
  });

  it('Prüfliste: nicht mehr offen, sondern in der Liste der ausgenommenen; F8 überspringt sie', () => {
    const kx = k({ '0:Flurstück': verzicht, '0:Telefon': verzicht });
    const offen = offeneAngaben([abschnitt.felder], leeresProfil(), kx, wert);
    expect(offen.map((o) => o.einheit)).toEqual(['0:Mail']);
    const aus = ausgenommeneAngaben([abschnitt.felder], leeresProfil(), kx, wert);
    expect(aus.map((o) => [o.id, o.voll, o.ausnahme.am])).toEqual([
      ['0:Telefon', false, '2026-12-02'],
      ['0:Flurstück', false, '2026-12-02'],
    ]);
    expect(naechsteOffene(offen, abschnitt.felder, null)).toBe('0:Mail');
    // ohne Ausnahmen keine Liste
    expect(ausgenommeneAngaben([abschnitt.felder], leeresProfil(), k(), wert)).toEqual([]);
  });

  it('Füllstand und Status des Formulars: mit allen übrigen Angaben vollständig, die Ausnahmen gezählt', () => {
    const voll = (f: Feld) => (f.schluessel === '0:Flurstück' ? '' : 'x');
    expect(fuellstand([abschnitt.felder], leeresProfil(), voll)).toEqual({ gefuellt: 3, gesamt: 4 });
    const f = fuellstand([abschnitt.felder], leeresProfil(), voll, {}, { '0:Flurstück': verzicht });
    expect(f).toEqual({ gefuellt: 3, gesamt: 3, ausgenommen: 1 });
    expect(formularStatus(f, 0, null)).toBe('offen');
    expect(formularStatus(fuellstand([abschnitt.felder], leeresProfil(), voll), 0, null)).toBe('unvollstaendig');
  });

  it('eine Ausnahme an einer entfallenden Angabe ändert nichts', () => {
    const p = { ...leeresProfil(), bedingungen: { '0:Flurstück': { art: 'gruppe' as const, op: 'und' as const, teile: [{ art: 'merkmal' as const, merkmal: 'Gebäudeklasse', werte: ['5'] }] } } };
    const kx = formularKontext({ Gebäudeklasse: '1' }, abschnitt.felder, wert, { '0:Flurstück': verzicht });
    const e = einheiten(abschnitt, p, kx).find((x) => x.id === '0:Flurstück')!;
    expect([e.entfaellt, e.ausgenommen]).toEqual([true, undefined]);
    expect(abschnittStand(abschnitt, p, kx, wert).ausgenommen).toBe(0);
  });
});

describe('Ausnahmen in der Projektdatei', () => {
  const roh = {
    aktiveFassung: 'BAUA',
    antraege: {
      BAUA: { angelegt: '2026-11-01', ausnahmen: { '001-Bauantrag.frmsjf': { '0:Flurstück': verzicht } } },
      'BAUA 2': { angelegt: '2026-11-20' },
    },
  };

  it('gehören zum Antrag: gelesen, in der Ansicht des Antrags und unverändert zurückgeschrieben', () => {
    const a = abschnittAus(roh);
    expect(a.antraege.BAUA.ausnahmen).toEqual({ '001-Bauantrag.frmsjf': { '0:Flurstück': verzicht } });
    const { pd } = ansichtVon(a, 'BAUA', () => ({}));
    expect(pd.ausnahmen).toEqual({ '001-Bauantrag.frmsjf': { '0:Flurstück': verzicht } });
    expect(ansichtVon(a, 'BAUA 2', () => ({})).pd.ausnahmen).toBeUndefined();
    expect(abschnittVon(pd)).toEqual(roh);
  });

  it('zurückgenommen: der Eintrag verschwindet aus der Datei', () => {
    const { pd } = ansichtVon(abschnittAus(roh), 'BAUA', () => ({}));
    const ohne = abschnittVon({ ...pd, ausnahmen: undefined }) as { antraege: Record<string, Record<string, unknown>> };
    expect(ohne.antraege.BAUA).toEqual({ angelegt: '2026-11-01' });
  });

  it('zwei Arbeitsplätze nehmen verschiedene Angaben aus: beide bleiben; eine Rücknahme trifft nur ihre', () => {
    const zweite: Ausnahme = { grund: 'Telefon entbehrlich (Bauamt)', am: '2026-12-02' };
    const basis = abschnittAus(roh);
    const vorher = ansichtVon(basis, 'BAUA', () => ({})).pd;
    // inzwischen hat ein anderer Arbeitsplatz eine zweite Angabe ausgenommen
    const frisch = abschnittAus({ ...roh, antraege: { ...roh.antraege, BAUA: { ...roh.antraege.BAUA, ausnahmen: { '001-Bauantrag.frmsjf': { '0:Flurstück': verzicht, '0:Telefon': zweite } } } } });
    // hier wird die erste zurückgenommen
    const nachher = { ...vorher, ausnahmen: undefined };
    const z = aenderungAnwenden(frisch, vorher, nachher);
    expect(z.antraege.BAUA.ausnahmen).toEqual({ '001-Bauantrag.frmsjf': { '0:Telefon': zweite } });
    expect(ausnahmenAnwenden({ a: { x: verzicht } }, {}, { b: { y: zweite } })).toEqual({ a: { x: verzicht }, b: { y: zweite } });
  });

  it('wandern beim Umbenennen des Formulars mit', () => {
    const { abschnitt, anzahl } = formularVerweiseUmbenennen(roh, '001-Bauantrag.frmsjf', '002-Bauantrag.frmsjf');
    expect(anzahl).toBe(1);
    expect(abschnittAus(abschnitt).antraege.BAUA.ausnahmen).toEqual({ '002-Bauantrag.frmsjf': { '0:Flurstück': verzicht } });
    expect(alsAngaben(abschnittAus(abschnitt)).antraege!.BAUA.ausnahmen).toBeDefined();
  });

  it('gibt es unter dem neuen Namen schon Ausnahmen, werden sie zusammengeführt', () => {
    const zweite: Ausnahme = { grund: 'Telefon entbehrlich', am: '2026-12-01' };
    const mitZiel = { ...roh, antraege: { ...roh.antraege, BAUA: { ...roh.antraege.BAUA, ausnahmen: { ...roh.antraege.BAUA.ausnahmen, '002-Bauantrag.frmsjf': { '0:Telefon': zweite } } } } };
    const { abschnitt } = formularVerweiseUmbenennen(mitZiel, '001-Bauantrag.frmsjf', '002-Bauantrag.frmsjf');
    expect(abschnittAus(abschnitt).antraege.BAUA.ausnahmen).toEqual({ '002-Bauantrag.frmsjf': { '0:Telefon': zweite, '0:Flurstück': verzicht } });
  });
});
