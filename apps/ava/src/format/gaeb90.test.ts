import { describe, expect, it } from 'vitest';
import { musterLv } from '../__fixtures__/muster';
import { positionen } from '../lv/modell';
import { angebotUebernehmen } from './gaeb';
import { cp850, gaeb90Dekodieren, gaeb90Lesen, gaeb90Maske, gaeb90Pruefen, gaeb90Schreiben, istGaeb90 } from './gaeb90';
import { alsText, textAlsAbsaetze } from './rtf';

const zeilenVon = (b: Uint8Array) => gaeb90Dekodieren(b).split('\r\n').filter(Boolean);

describe('GAEB 90', () => {
  it('Zeichensatz IBM 850: Umlaute, ², € als EUR; zurück unverändert', () => {
    const b = cp850('Fläche m² Öl ß 5 €');
    expect([...b.slice(2, 3)]).toEqual([0x84]);
    expect(gaeb90Dekodieren(b)).toBe('Fläche m² Öl ß 5 EUR');
  });

  it('D83: 80 Zeichen je Zeile, Satznummer fortlaufend, Maske, keine Preise; kommt mit Gliederung, Texten und Mengen zurück', () => {
    const lv = musterLv();
    expect(gaeb90Pruefen(lv)).toEqual([]);
    const b = gaeb90Schreiben(lv, { dp: 83, jetzt: new Date(2026, 11, 2) });
    expect(istGaeb90(b)).toBe(true);
    const z = zeilenVon(b);
    expect(z.every((x) => x.length === 80)).toBe(true);
    expect(z.map((x) => Number(x.slice(74)))).toEqual(z.map((_, i) => i + 1));
    expect(z[0].slice(0, 2)).toBe('00');
    expect(z[0].slice(10, 13)).toBe('83L');
    expect(z[0].slice(62, 71)).toBe(gaeb90Maske(lv.ozMaske));
    expect(z[0].slice(71, 73)).toBe('90');
    expect(z.some((x) => x.startsWith('23'))).toBe(false);
    const pos = z.find((x) => x.startsWith('21'))!;
    expect(pos.slice(11, 14)).toMatch(/^[NGA][NEM]N$/);
    expect(pos.slice(23, 34)).toMatch(/^\d{11}$/);

    const g = gaeb90Lesen(b);
    expect(g.dp).toBe(83);
    const vorher = positionen(lv).map(({ pos, pfad }) => ({
      oz: [...pfad.map((a) => a.oz), pos.oz].join('.'),
      kurz: pos.kurztext.slice(0, 70),
      menge: pos.menge ?? 0,
      einheit: pos.einheit.slice(0, 4),
      art: pos.positionsart,
    }));
    const nachher = positionen(g.lv).map(({ pos, pfad }) => ({ oz: [...pfad.map((a) => a.oz), pos.oz].join('.'), kurz: pos.kurztext, menge: pos.menge, einheit: pos.einheit, art: pos.positionsart }));
    expect(nachher).toEqual(vorher);
    const lang = positionen(lv).find(({ pos }) => alsText(pos.langtext).trim())!.pos;
    const lang2 = positionen(g.lv).find(({ pos }) => pos.kurztext === lang.kurztext.slice(0, 70))!.pos;
    expect(alsText(lang2.langtext).replace(/\s+/g, ' ').trim()).toBe(
      alsText(lang.langtext)
        .replace(/^[-•] /gm, '')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^- /, ''),
    );
  });

  it('D84: Einheitspreise mit drei Stellen, Gesamtbetrag; als Angebot ins LV übernommen', () => {
    const lv = musterLv();
    const bieter = lv.bieter.find((b) => b.id !== 0)!;
    const b = gaeb90Schreiben(lv, { dp: 84, bieterId: bieter.id });
    const z = zeilenVon(b);
    const ep = z.find((x) => x.startsWith('23'))!;
    expect(ep.slice(12, 22)).toMatch(/^\d{10}$/);
    expect(ep.slice(24, 36)).toMatch(/^\d{12}$/);
    const g = gaeb90Lesen(b);
    expect(g.preise.size).toBeGreaterThan(0);
    const leer = { ...lv, bieter: lv.bieter.filter((x) => x.id === 0) };
    const u = angebotUebernehmen(leer, g);
    expect(u.ohneZuordnung).toEqual([]);
    const erwartet = positionen(lv)
      .map(({ pos }) => pos.preise[String(bieter.id)]?.ep)
      .filter((x) => x !== undefined && x !== null);
    expect(u.zugeordnet).toBe(erwartet.length);
    expect(
      positionen(u.lv)
        .map(({ pos }) => pos.preise[String(u.bieterId)]?.ep)
        .filter((x) => x !== undefined),
    ).toEqual(erwartet);
  });

  it('fremde Datei mit verschobenen Spalten und ohne Füllzeichen wird trotzdem gelesen', () => {
    const t = [
      '00 81L 1122PPP0090 000007',
      '02Neubau Sportheim 000009',
      '1101 N 000016',
      '12Hauptgebäude 000017',
      '110101 N 000018',
      '12Allgemein 000019',
      '210101001 NNN 00000001000Psch 000020',
      '230101001 0000080000 000000080000 000021',
      '25Baustelleneinrichtung 000022',
      '26 Einrichtung der Baustelle inkl. Kran 000023',
      '310101 000024',
      '110102 N 000028',
      '12Erd- und Rohbau 000029',
      '210102001 NNN 00000950000m³ 000030',
      '25Aushub 000032',
      '310102 000050',
      '3101 000026',
      '99000005755000 1900000006848450 00006000052',
    ].join('\r\n');
    const g = gaeb90Lesen(cp850(t));
    expect(g.dp).toBe(81);
    expect(g.lv.kopf.bezeichnung).toBe('Neubau Sportheim');
    const ps = positionen(g.lv);
    expect(ps.map(({ pos, pfad }) => [...pfad.map((a) => a.oz), pos.oz].join('.'))).toEqual(['01.01.001', '01.02.001']);
    expect(ps.map(({ pos }) => [pos.kurztext, pos.menge, pos.einheit])).toEqual([
      ['Baustelleneinrichtung', 1, 'Psch'],
      ['Aushub', 950, 'm³'],
    ]);
    expect(alsText(ps[0].pos.langtext)).toBe('Einrichtung der Baustelle inkl. Kran');
    expect(g.preise.get('01.01.001')).toBe(800);
    expect(g.lv.elemente[0].art === 'abschnitt' && g.lv.elemente[0].kurztext).toBe('Hauptgebäude');
  });

  it('OZ-Maske über 9 Stellen oder nicht numerische OZ: Export verweigert mit Grund', () => {
    const lv = musterLv();
    const lang = { ...lv, ozMaske: { ...lv.ozMaske, position: { stellen: 9, schritt: 10 } } };
    expect(gaeb90Pruefen(lang).find((h) => h.sperrt)?.text).toMatch(/höchstens 9/);
    expect(() => gaeb90Schreiben(lang, { dp: 83 })).toThrow(/höchstens 9/);
  });

  it('negativer Einheitspreis und Gesamtbetrag: Vorzeichen in der Spalte davor, kommt richtig zurück', () => {
    const lv = musterLv();
    const bieter = lv.bieter.find((b) => b.id !== 0)!;
    const erste = positionen(lv)[0].pos;
    erste.preise[String(bieter.id)] = { ...erste.preise[String(bieter.id)], ep: -12.5 };
    const b = gaeb90Schreiben(lv, { dp: 84, bieterId: bieter.id });
    const ep = zeilenVon(b).find((x) => x.startsWith('23'))!;
    expect(ep[11]).toBe('-');
    expect(ep.slice(12, 23)).toBe('00000012500');
    if ((erste.menge ?? 0) > 0) expect(ep[23]).toBe('-');
    const g = gaeb90Lesen(b);
    expect([...g.preise.values()][0]).toBe(-12.5);
  });

  it('Hinweis als erstes Kind eines Abschnitts bleibt ein Hinweis; Kurztext und Langtext getrennt', () => {
    const lv = musterLv();
    const a = lv.elemente.find((e) => e.art === 'abschnitt')!;
    if (a.art !== 'abschnitt') throw new Error();
    a.langtext = [];
    a.kinder.unshift({ id: 'h1', art: 'hinweis', kurztext: 'Vorbemerkung zum Abschnitt', langtext: textAlsAbsaetze('Alle Maße am Bau prüfen.') });
    const g = gaeb90Lesen(gaeb90Schreiben(lv, { dp: 83 }));
    const a2 = g.lv.elemente.find((e) => e.art === 'abschnitt')!;
    if (a2.art !== 'abschnitt') throw new Error();
    expect(a2.langtext).toEqual([]);
    const h = a2.kinder[0];
    expect(h.art).toBe('hinweis');
    expect(h.kurztext).toBe('Vorbemerkung zum Abschnitt');
    expect(alsText(h.art === 'hinweis' ? h.langtext : []).trim()).toBe('Alle Maße am Bau prüfen.');
  });

  it('Datei mit UTF-8-BOM wird erkannt und gelesen', () => {
    const b = gaeb90Schreiben(musterLv(), { dp: 83 });
    const mitBom = new Uint8Array([0xef, 0xbb, 0xbf, ...b]);
    expect(istGaeb90(mitBom)).toBe(true);
    expect(gaeb90Lesen(mitBom).dp).toBe(83);
  });
});
