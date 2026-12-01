import { describe, expect, it } from 'vitest';
import { VORGABE_MERKMALE } from '../bedingung';
import type { KurzKontext } from './kurz';
import { paketAusDateien, paketPruefen } from './paket';
import type { Modul, Regeldatei, ZusammenhangDatei } from './typen';
import { aktiveZusammenhaenge, normVerbindlichkeit, zusammenhaengeMit, zusammenhangAufbau, zusammenhangBaum } from './zusammenhang';

const PFAD = 'module/land/zusammenhaenge.json';

/** kleiner Zusammenhang: Abzweig nach dem Verfahren, im Freistellungszweig ein Verweis und eine Quelle */
function datei(): ZusammenhangDatei {
  return {
    format: 1,
    modul: 'land',
    version: '2026-12-01',
    zusammenhaenge: {
      frage: {
        frage: 'Wann muss es vorliegen?',
        thema: 'verfahren',
        start: 'a',
        knoten: {
          a: { art: 'ausgang', text: 'Gebäude' },
          p1: { art: 'paragraf', ref: 'land/bo/68', fundstelle: '68/2', aussage: 'vor der Genehmigung' },
          e1: { art: 'ergebnis', text: 'vorher' },
          p2: { art: 'paragraf', ref: 'land/bo/63', fundstelle: '63/6', genauer: 'Satz 2', aussage: 'bei Baubeginn' },
          q: { art: 'quelle', titel: 'DIN 277', verbindlichkeit: 'norm', fundstelle: '6.1 e', url: 'https://example.org/din.pdf', aussage: 'Dachräume ohne Nutzung zählen nicht' },
          e2: { art: 'ergebnis', text: 'bei Baubeginn' },
        },
        kanten: [
          { von: 'a', nach: 'p1', art: 'zweig', titel: 'Genehmigung', wenn: { m: 'Verfahren', in: ['Baugenehmigungsverfahren'] } },
          { von: 'a', nach: 'p2', art: 'zweig', titel: 'Freistellung', wenn: { m: 'Verfahren', in: ['Genehmigungsfreistellung'] } },
          { von: 'p1', nach: 'e1', art: 'ergibt' },
          { von: 'p2', nach: 'q', art: 'verweist', grund: 'weil' },
          { von: 'p2', nach: 'e2', art: 'ergibt' },
        ],
      },
    },
  };
}
const z = () => datei().zusammenhaenge.frage;

const ctx = (merkmale: Record<string, string>): KurzKontext => ({ merkmale, fakten: {}, einreichung: '2026-12-01', heute: '2026-12-01', bausteine: {} });

describe('Zusammenhänge – Aufbau', () => {
  it('eine gültige Datei hat keine Fehler', () => {
    expect(zusammenhangAufbau(datei(), PFAD)).toEqual([]);
  });

  it('Format, Ordner und Pflichtfelder', () => {
    const d = { ...datei(), format: 2, modul: 'anders' };
    const f = zusammenhangAufbau(d, PFAD).join('\n');
    expect(f).toMatch(/Format 2/);
    expect(f).toMatch(/nicht im Ordner seines Moduls/);
    const k = datei();
    k.zusammenhaenge.frage.knoten.q = { art: 'quelle', titel: '', verbindlichkeit: 'irgendwas' as never, fundstelle: '', url: 'http://unsicher', aussage: '' };
    const g = zusammenhangAufbau(k, PFAD).join('\n');
    for (const m of [/Titel fehlt/, /Verbindlichkeit „irgendwas“/, /Fundstelle fehlt/, /Aussage fehlt/, /https/]) expect(g).toMatch(m);
    expect(zusammenhangAufbau(null, PFAD)).toEqual([`${PFAD}: kein Objekt`]);
  });

  it('Fundstelle gehört zum Paragrafen; Verweis im Format modul/norm/§', () => {
    const d = datei();
    d.zusammenhaenge.frage.knoten.p1 = { art: 'paragraf', ref: 'land/bo', fundstelle: '67/2', aussage: 'x' };
    d.zusammenhaenge.frage.knoten.p2 = { art: 'paragraf', ref: 'land/bo/63', fundstelle: '64/6', aussage: 'x' };
    const f = zusammenhangAufbau(d, PFAD).join('\n');
    expect(f).toMatch(/Verweis „land\/bo“ ist nicht/);
    expect(f).toMatch(/Fundstelle „64\/6“ gehört nicht zu § 63/);
  });

  it('Abzweige brauchen Namen und Bedingung, Bedingungen gibt es nur an Abzweigen, keine Mischung', () => {
    const d = datei();
    d.zusammenhaenge.frage.kanten[0] = { von: 'a', nach: 'p1', art: 'zweig' };
    d.zusammenhaenge.frage.kanten[2] = { von: 'p1', nach: 'e1', art: 'ergibt', wenn: { immer: true } };
    const f = zusammenhangAufbau(d, PFAD).join('\n');
    expect(f).toMatch(/Abzweig braucht Namen/);
    expect(f).toMatch(/nur an Abzweigen/);
    const m = datei();
    m.zusammenhaenge.frage.kanten[1] = { von: 'a', nach: 'p2', art: 'verweist' };
    expect(zusammenhangAufbau(m, PFAD).join('\n')).toMatch(/Abzweige und andere Kanten gemischt/);
  });

  it('der Pfad ist ein Baum vom Start aus: keine zweite eingehende Kante, nichts Unverbundenes, keine Kreise', () => {
    const zwei = datei();
    zwei.zusammenhaenge.frage.kanten.push({ von: 'p1', nach: 'q', art: 'verweist' });
    expect(zusammenhangAufbau(zwei, PFAD).join('\n')).toMatch(/Knoten q: 2 eingehende Kanten/);
    const lose = datei();
    lose.zusammenhaenge.frage.knoten.x = { art: 'ergebnis', text: 'lose' };
    expect(zusammenhangAufbau(lose, PFAD).join('\n')).toMatch(/Knoten x: nicht verbunden/);
    const kreis = datei();
    kreis.zusammenhaenge.frage.knoten.k1 = { art: 'ausgang', text: '1' };
    kreis.zusammenhaenge.frage.knoten.k2 = { art: 'ausgang', text: '2' };
    kreis.zusammenhaenge.frage.kanten.push({ von: 'k1', nach: 'k2', art: 'verweist' }, { von: 'k2', nach: 'k1', art: 'verweist' });
    expect(zusammenhangAufbau(kreis, PFAD).join('\n')).toMatch(/Knoten k1: vom Start aus nicht erreichbar/);
    const start = datei();
    start.zusammenhaenge.frage.kanten.push({ von: 'p2', nach: 'a', art: 'verweist' });
    expect(zusammenhangAufbau(start, PFAD).join('\n')).toMatch(/in den Start „a“ führt eine Kante/);
  });

  it('Pfad und jeder Abzweig führen zu einem Ergebnis; von einem Ergebnis geht nichts aus', () => {
    const d = datei();
    d.zusammenhaenge.frage.kanten = d.zusammenhaenge.frage.kanten.filter((k) => k.nach !== 'e2');
    delete (d.zusammenhaenge.frage.knoten as Record<string, unknown>).e2;
    expect(zusammenhangAufbau(d, PFAD).join('\n')).toMatch(/Zweig „Freistellung“ führt zu keinem Ergebnis/);
    const e = datei();
    e.zusammenhaenge.frage.kanten.push({ von: 'e1', nach: 'q', art: 'verweist' });
    expect(zusammenhangAufbau(e, PFAD).join('\n')).toMatch(/von einem Ergebnis geht keine Kante aus/);
  });
});

describe('Zusammenhänge – Baum und Abzweige', () => {
  it('Baum vom Start, Kinder in der Reihenfolge der Kanten', () => {
    const b = zusammenhangBaum(z());
    expect(b.id).toBe('a');
    expect(b.kinder.map((k) => k.id)).toEqual(['p1', 'p2']);
    expect(b.kinder[1].kinder.map((k) => [k.id, k.kante?.art])).toEqual([
      ['q', 'verweist'],
      ['e2', 'ergibt'],
    ]);
    // ohne Kontext keine Wertung
    expect(b.kinder[0].gilt).toBeUndefined();
  });

  it('Abzweige werden gegen die Angaben gewertet: ja, nein, offen mit der fehlenden Angabe', () => {
    const frei = zusammenhangBaum(z(), ctx({ Verfahren: 'Genehmigungsfreistellung' }));
    expect(frei.kinder.map((k) => k.gilt)).toEqual(['nein', 'ja']);
    const offen = zusammenhangBaum(z(), ctx({}));
    expect(offen.kinder.map((k) => k.gilt)).toEqual(['offen', 'offen']);
    expect(offen.kinder[0].offen).toEqual(['merkmal:Verfahren']);
  });

  it('ein Abzweig über einen Baustein, den der Kontext nicht kennt, bleibt offen statt abzustürzen', () => {
    const k = z();
    k.kanten[0] = { ...k.kanten[0], wenn: { $: 'fehlt_im_kontext' } };
    const b = zusammenhangBaum(k, ctx({ Verfahren: 'Genehmigungsfreistellung' }));
    expect(b.kinder.map((x) => x.gilt)).toEqual(['offen', 'ja']);
    expect(b.kinder[0].offen).toBeUndefined();
  });

  it('auch eine ungeprüfte Datei mit Kreis führt nicht in eine Endlosschleife', () => {
    const k = z();
    k.kanten.push({ von: 'e2', nach: 'p2', art: 'verweist' });
    expect(zusammenhangBaum(k).kinder[1].kinder.map((x) => x.id)).toEqual(['q', 'e2']);
  });
});

describe('Zusammenhänge – Auswahl und Verbindlichkeit', () => {
  const d = datei();
  const andere: ZusammenhangDatei = { ...datei(), modul: 'kreis', zusammenhaenge: { b: { ...z(), frage: 'Andere Frage' } } };

  it('nur aktive Module, nach Frage sortiert; Paragraf findet seine Zusammenhänge', () => {
    expect(aktiveZusammenhaenge([d, andere], [{ id: 'land' }]).map((e) => e.id)).toEqual(['land/frage']);
    expect(aktiveZusammenhaenge([d, andere], [{ id: 'land' }, { id: 'kreis' }]).map((e) => e.z.frage)).toEqual(['Andere Frage', 'Wann muss es vorliegen?']);
    const liste = aktiveZusammenhaenge([d], [{ id: 'land' }]);
    expect(zusammenhaengeMit(liste, 'land/bo/63').map((e) => e.id)).toEqual(['land/frage']);
    expect(zusammenhaengeMit(liste, 'land/bo/4')).toEqual([]);
  });

  it('Verbindlichkeit nach der Norm', () => {
    expect(normVerbindlichkeit({ kurz: 'BauO NRW', titel: 'Landesbauordnung 2018' })).toBe('gesetz');
    expect(normVerbindlichkeit({ kurz: 'BauPrüfVO', titel: 'Verordnung über bautechnische Prüfungen' })).toBe('verordnung');
    expect(normVerbindlichkeit({ kurz: 'ArbStättV', titel: 'Verordnung über Arbeitsstätten' })).toBe('verordnung');
    expect(normVerbindlichkeit({ kurz: 'VV TB NRW', titel: 'Verwaltungsvorschrift Technische Baubestimmungen NRW' })).toBe('verwaltungsvorschrift');
    expect(normVerbindlichkeit({ kurz: 'Gestaltungssatzung', titel: 'Gestaltungssatzung Altstadt' })).toBe('gesetz');
    // „vo“ am Wortende allein macht keine Verordnung
    expect(normVerbindlichkeit({ kurz: 'Satzung Rivo', titel: 'Satzung Rivo' })).toBe('gesetz');
  });
});

describe('Zusammenhänge im Paket', () => {
  const modul = (id: string, ebene: Modul['ebene'], extra: Partial<Modul> = {}): Modul => ({
    format: 1,
    id,
    name: id,
    ebene,
    version: '2026-12-01',
    normen: {},
    ...extra,
  });
  const land = modul('land', 'land', { schluessel: '05', normen: { bo: { kurz: 'BO', titel: 'Bauordnung', thema: 'bauordnung', quelle: { art: 'verweis' } } } });
  const regel: Regeldatei = { format: 1, modul: 'land', norm: 'bo', fassung: '2026-01-01', version: 1, paragrafen: { '63': { grund: 'g' } } };
  const dateien = (z: unknown) => ({ 'module/bund/modul.json': modul('bund', 'bund'), 'module/land/modul.json': land, 'module/land/bo@2026-01-01.json': regel, [PFAD]: z });

  it('paketAusDateien liest die Datei; ein gültiges Paket hat keine Fehler (Paragrafen brauchen keine eigene Regel)', () => {
    const p = paketAusDateien(dateien(datei()), 'x');
    expect(p.zusammenhaenge.map((d) => d.datei)).toEqual([PFAD]);
    expect(paketPruefen(p, VORGABE_MERKMALE)).toEqual([]);
  });

  it('eine Datei in einem neueren Format wird übergangen, das Paket bleibt gültig (spätere App-Versionen)', () => {
    const p = paketAusDateien(dateien({ ...datei(), format: 2 } as unknown as ZusammenhangDatei), 'x');
    expect(p.zusammenhaenge).toEqual([]);
    expect(paketPruefen(p, VORGABE_MERKMALE)).toEqual([]);
  });

  it('Aufbaufehler, unsichtbare Normen, falsche Bedingungen und leere Prüfsummen lehnt die Paketprüfung ab', () => {
    expect(paketPruefen(paketAusDateien(dateien({ ...datei(), format: 0 }), 'x'), VORGABE_MERKMALE).join('\n')).toMatch(/Format 0/);
    const d = datei();
    d.zusammenhaenge.frage.knoten.p1 = { art: 'paragraf', ref: 'kreis/x/68', fundstelle: '68/2', aussage: 'x' };
    d.zusammenhaenge.frage.knoten.p2 = { art: 'paragraf', ref: 'land/bo/63', fundstelle: '63/6', aussage: 'x', stand: { '63/6': 'e3b0c442' } };
    d.zusammenhaenge.frage.kanten[0].wenn = { m: 'Verfahren', in: ['gibt es nicht'] };
    const f = paketPruefen(paketAusDateien(dateien(d), 'x'), VORGABE_MERKMALE).join('\n');
    expect(f).toMatch(/Norm „kreis\/x“ ist für land nicht sichtbar/);
    expect(f).toMatch(/Merkmal „Verfahren“ hat keinen Wert „gibt es nicht“/);
    expect(f).toMatch(/Prüfsumme von „63\/6“ ist die eines leeren Texts/);
  });

  it('eine Datei für ein Modul, das es nicht gibt', () => {
    const p = paketAusDateien({ ...dateien(datei()), 'module/fehlt/zusammenhaenge.json': { ...datei(), modul: 'fehlt' } }, 'x');
    expect(paketPruefen(p, VORGABE_MERKMALE).join('\n')).toMatch(/Modul „fehlt“ fehlt/);
  });
});
