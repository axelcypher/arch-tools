import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { musterLv } from '../__fixtures__/muster';
import type { Lv, LvElement, Position } from './modell';
import type { LvDruckOptionen, LvPdfDaten } from './lvPdf';
import { absatzUmbrechen, deckblattAngaben, logoPruefen, lvPdf, optionenFuer, pdfName, wirksam } from './lvPdf';
import { einstellungenAus, VORGABE } from '../einstellungen';

const daten = (lv: Lv, optionen: LvDruckOptionen): LvPdfDaten => ({
  lv,
  optionen,
  projekt: { code: 'P99', name: 'Musterhaus', vorhaben: 'Neubau Musterhaus', adresse: 'Musterweg 1, 12345 Musterstadt', bauherr: 'Erika Muster\nMusterweg 1\n12345 Musterstadt' },
  buero: 'Musterbüro Architekten\nMusterweg 2\n12345 Musterstadt',
  logoInKopf: true,
  bieterfelder: ['Firma', 'Anschrift', '', 'Telefon', 'E-Mail'],
  erklaerung: 'Ich/Wir bieten die Ausführung der beschriebenen Leistungen zu den eingesetzten Preisen an.',
});

/** Text aller Seiten (pdf-lib schreibt die Standardschriften als Hex-Strings in WinAnsi) */
async function seitenText(pdf: Uint8Array): Promise<string[]> {
  const { inflateSync } = await import('node:zlib');
  const doc = await PDFDocument.load(pdf);
  return doc.getPages().map((p) => {
    const inhalte = p.node.Contents();
    const stroeme = inhalte && 'asArray' in inhalte ? (inhalte as unknown as { asArray(): unknown[] }).asArray() : [inhalte];
    let roh = '';
    for (const ref of stroeme) {
      const strom = doc.context.lookup(ref as never) as unknown as { getContents(): Uint8Array; dict: { get(n: unknown): unknown } };
      const bytes = strom.getContents();
      let text: Uint8Array;
      try {
        text = inflateSync(bytes);
      } catch {
        text = bytes;
      }
      roh += new TextDecoder('latin1').decode(text);
    }
    return [...roh.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)].map((m) => new TextDecoder('windows-1252').decode(Uint8Array.from(m[1].match(/../g)!.map((h) => parseInt(h, 16))))).join(' ');
  });
}

/** großes LV: 6 Abschnitte mit je 25 Positionen und langem Langtext */
function grossesLv(): Lv {
  const lv = musterLv();
  const langtext = Array.from({ length: 4 }, (_, i) => ({
    laeufe: [{ text: `Absatz ${i + 1}: Liefern und fachgerecht einbauen nach Herstellervorschrift, einschließlich aller Neben- und Befestigungsarbeiten sowie Anschlüsse an angrenzende Bauteile.` }],
  }));
  lv.elemente = Array.from(
    { length: 6 },
    (_, a): LvElement => ({
      id: `a${a}`,
      art: 'abschnitt',
      oz: String(a + 1),
      kurztext: `Abschnitt ${a + 1}`,
      langtext: [],
      kinder: Array.from(
        { length: 25 },
        (_, p): Position => ({
          id: `a${a}p${p}`,
          art: 'position',
          oz: String((p + 1) * 10),
          kurztext: `Position ${a + 1}.${p + 1}`,
          langtext,
          einheit: 'm²',
          menge: 10 + p,
          positionsart: p === 3 ? 'bedarf' : 'normal',
          preise: { '0': { ep: 12.5 }, '1': { ep: 11 } },
        }),
      ),
    }),
  );
  lv.bieter = [
    { id: 0, name: 'Kostenansatz LV' },
    { id: 1, name: 'Muster Bau GmbH', anschrift: 'Baustraße 1\n12345 Musterstadt', nachlass: -2 },
  ];
  return lv;
}

describe('LV als PDF – Optionen', () => {
  it('setzt je Art passende Vorgaben und wirksame Optionen', () => {
    const l = optionenFuer('langtext');
    expect(l).toMatchObject({ art: 'langtext', preise: 'felder', hinweise: true, deckblatt: true });
    const k = optionenFuer('kurztext', l);
    expect(k).toMatchObject({ art: 'kurztext', preise: 'ohne', hinweise: false });
    expect(wirksam(k)).toMatchObject({ abschnittSummen: false, zusammenstellung: false, uebertrag: false, bieterangaben: false });
    const b = optionenFuer('blankett', { ...k, preise: 1 });
    expect(wirksam({ ...b, preise: 1 })).toMatchObject({ preise: 'felder', bieterangaben: true, uebertrag: false });
    expect(wirksam({ ...l, preise: 1 })).toMatchObject({ uebertrag: true, bieterangaben: false });
  });

  it('benennt die Datei nach Art und Preisen', () => {
    const lv = grossesLv();
    expect(pdfName('P99 LV G13 Fliesen', optionenFuer('langtext'), lv)).toBe('P99 LV G13 Fliesen Langtext-LV');
    expect(pdfName('P99 LV G13', { ...optionenFuer('kurztext'), preise: 1 }, lv)).toBe('P99 LV G13 Kurztext-LV Muster Bau GmbH');
    expect(pdfName('P99 LV G13', { ...optionenFuer('langtext'), preise: 0 }, lv)).toBe('P99 LV G13 Langtext-LV Kostenansatz');
  });

  it('nimmt Bauvorhaben und Bauherr aus dem Projekt, wo der LV-Kopf leer ist', () => {
    const lv = musterLv();
    lv.kopf = { ...lv.kopf, projektName: undefined, projekt: undefined, auftraggeber: undefined, ersteller: undefined, eroeffnung: '2026-12-20T10:00', bindefrist: '2027-01-31' };
    const a = new Map(deckblattAngaben(daten(lv, optionenFuer('langtext'))));
    expect(a.get('Bauvorhaben')).toBe('Neubau Musterhaus\nMusterweg 1, 12345 Musterstadt');
    expect(a.get('Bauherr / Auftraggeber')).toContain('Erika Muster');
    expect(a.get('Aufgestellt von')).toContain('Musterbüro');
    expect(a.get('Angebotsabgabe')).toBe('20.12.2026, 10:00 Uhr');
    expect(a.get('Bindefrist bis')).toBe('31.01.2027');
    lv.kopf.auftraggeber = 'Stadt Musterstadt';
    expect(new Map(deckblattAngaben(daten(lv, optionenFuer('langtext')))).get('Bauherr / Auftraggeber')).toBe('Stadt Musterstadt');
  });
});

describe('LV als PDF – Umbruch', () => {
  it('bricht formatierten Text um, rückt Listen ein und zeigt leere Bieterergänzungen als Feld', async () => {
    const doc = await PDFDocument.create();
    const { StandardFonts } = await import('pdf-lib');
    const s = {
      normal: await doc.embedFont(StandardFonts.Helvetica),
      fett: await doc.embedFont(StandardFonts.HelveticaBold),
      kursiv: await doc.embedFont(StandardFonts.HelveticaOblique),
      fettKursiv: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
    };
    const z = absatzUmbrechen(
      { laeufe: [{ text: 'Wand' }, { text: 'fliesen', fett: true }, { text: ' verlegen in Mörtelbett nach DIN 18352, Fabrikat: ' }, { text: '', ergaenzung: 'APTSE=2_TE=B_NR=1' }] },
      s,
      9,
      120,
    );
    expect(z.length).toBeGreaterThan(1);
    // „Wand“ und „fliesen“ bleiben in einer Zeile beieinander
    expect(z[0].teile.slice(0, 2).map((t) => t.text)).toEqual(['Wand', 'fliesen']);
    expect(z[0].teile[1].font).toBe(s.fett);
    expect(z.flatMap((x) => x.teile).some((t) => t.feld)).toBe(true);
    for (const zeile of z) for (const t of zeile.teile) expect(t.x + t.breite).toBeLessThanOrEqual(120.01);
    const liste = absatzUmbrechen({ laeufe: [{ text: 'Punkt' }], liste: 'nummer' }, s, 9, 200, 3);
    expect(liste[0].marke?.text).toBe('3.');
    expect(liste[0].teile[0].x).toBeGreaterThan(10);
    // überlanges Wort wird hart getrennt
    const lang = absatzUmbrechen({ laeufe: [{ text: 'X'.repeat(200) }] }, s, 9, 100);
    expect(lang.length).toBeGreaterThan(3);
  });
});

describe('LV als PDF – Dokument', () => {
  it('Langtext-LV für Bieter: Deckblatt mit Bieterfeldern, Seitenzahlen, Abschnittssummen und Zusammenstellung', async () => {
    const lv = grossesLv();
    const pdf = await lvPdf(daten(lv, optionenFuer('langtext')));
    const seiten = await seitenText(pdf);
    expect(seiten.length).toBeGreaterThan(5);
    expect(seiten[0]).toContain('Leistungsbeschreibung mit Leistungsverzeichnis');
    expect(seiten[0]).toContain('Angaben des Bieters');
    expect(seiten[0]).toContain('Unterschrift und Stempel des Bieters');
    expect(seiten[0]).toContain('Neubau Musterhaus');
    seiten.forEach((t, i) => expect(t).toContain(`Seite ${i + 1} von ${seiten.length}`));
    expect(seiten[1]).toContain('Leistungsbeschreibung');
    expect(seiten.join(' ')).toContain('Summe 01 Abschnitt 1');
    expect(seiten.join(' ')).toContain('nur EP');
    expect(seiten[seiten.length - 1]).toContain('Zusammenstellung');
    expect(seiten.join(' ')).not.toContain('Übertrag');
    const doc = await PDFDocument.load(pdf);
    expect(doc.getTitle()).toContain('Langtext-LV');
    expect(doc.getPage(0).getWidth()).toBeCloseTo(595.28, 1);
  });

  it('mit Preisen eines Bieters: Übertrag auf jeder Folgeseite, Summen mit Nachlass', async () => {
    const lv = grossesLv();
    const pdf = await lvPdf(daten(lv, { ...optionenFuer('langtext'), preise: 1 }));
    const seiten = await seitenText(pdf);
    const lvSeiten = seiten.slice(1, -1);
    expect(lvSeiten.length).toBeGreaterThan(3);
    // jede LV-Seite außer der ersten beginnt mit einem Übertrag, jede außer der letzten endet mit einem
    lvSeiten.slice(1).forEach((t) => expect(t).toContain('Übertrag'));
    expect(seiten[0]).toContain('Muster Bau GmbH');
    expect(seiten[0]).not.toContain('Angaben des Bieters');
    const alles = seiten.join(' ');
    // 6 × (Summe 10..34 m² ohne Bedarfsposition 13) × 11 €
    const netto = 6 * ((10 + 34) * 12.5 - 13) * 11;
    expect(alles).toContain(netto.toLocaleString('de-DE', { minimumFractionDigits: 2 }));
    expect(alles).toContain('Nachlass 2 %');
    expect(alles).toContain('(143,00)');
  });

  it('Kurztext-LV ohne Preise und Blankett', async () => {
    const lv = grossesLv();
    const kurz = await seitenText(await lvPdf(daten(lv, optionenFuer('kurztext'))));
    expect(kurz[0]).toContain('Kurztext-Leistungsverzeichnis');
    expect(kurz.join(' ')).not.toContain('Zusammenstellung');
    expect(kurz.join(' ')).not.toContain('Absatz 1');
    const blankett = await seitenText(await lvPdf(daten(lv, optionenFuer('blankett'))));
    expect(blankett[0]).toContain('Angebotsblankett');
    expect(blankett[0]).toContain('Angaben des Bieters');
    expect(blankett.length).toBeLessThan((await seitenText(await lvPdf(daten(lv, optionenFuer('langtext'))))).length);
  });

  it('ohne Deckblatt, leeres LV und Zeichen außerhalb der Standardschrift', async () => {
    const lv = musterLv();
    lv.elemente = [];
    lv.kopf.bezeichnung = 'Łukasz Fliesen ş';
    const seiten = await seitenText(await lvPdf(daten(lv, { ...optionenFuer('langtext'), deckblatt: false })));
    expect(seiten[0]).toContain('Das LV enthält noch keine Positionen.');
    expect(seiten[0]).toContain('Lukasz Fliesen s');
  });

  it('bettet ein Logo ein; ein unbrauchbares Logo meldet logoPruefen, das PDF entsteht ohne', async () => {
    const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
    expect(await logoPruefen(png)).toBeNull();
    const pdf = await lvPdf({ ...daten(musterLv(), optionenFuer('kurztext')), logo: { daten: png } });
    expect((await PDFDocument.load(pdf)).getPageCount()).toBeGreaterThan(0);
    const gif = new TextEncoder().encode('GIF89a……');
    expect(await logoPruefen(gif)).toBe('Das Logo ist kein PNG- oder JPG-Bild.');
    expect(await logoPruefen(png.slice(0, 20))).toBe('Das Logo ist beschädigt und lässt sich nicht lesen.');
    for (const kaputt of [gif, png.slice(0, 20)]) expect((await PDFDocument.load(await lvPdf({ ...daten(musterLv(), optionenFuer('kurztext')), logo: { daten: kaputt } }))).getPageCount()).toBeGreaterThan(0);
  });

  it('Übertrag: Betrag am Seitenende gleich dem am Anfang der Folgeseite und gleich der Summe der zählenden Positionen', async () => {
    const lv = grossesLv();
    // im ersten Abschnitt eine Wahl- und eine Nachtragsposition – beide zählen weder im Übertrag noch in der Summe
    const a0 = lv.elemente[0] as Extract<LvElement, { art: 'abschnitt' }>;
    (a0.kinder[1] as Position).positionsart = 'wahl';
    (a0.kinder[2] as Position).nachtrag = 1;
    (a0.kinder[5] as Position).preise['1'] = { ep: 11, pauschal: 1000 };
    const seiten = await seitenText(await lvPdf(daten(lv, { ...optionenFuer('kurztext'), preise: 1, zusammenstellung: false })));
    const betraege = seiten.map((t) => [...t.matchAll(/Übertrag ([\d.]+,\d\d)/g)].map((m) => Number(m[1].replace(/\./g, '').replace(',', '.'))));
    // Seite 2 (erste LV-Seite) endet mit einem Übertrag, die nächste beginnt mit demselben
    const lvSeiten = betraege.slice(1);
    expect(lvSeiten.length).toBeGreaterThan(2);
    expect(lvSeiten[0]).toHaveLength(1);
    for (let i = 1; i < lvSeiten.length - 1; i++) {
      expect(lvSeiten[i]).toHaveLength(2);
      expect(lvSeiten[i][0]).toBe(lvSeiten[i - 1][lvSeiten[i - 1].length - 1]);
    }
    // Gesamtsumme: 6 Abschnitte, ohne Bedarf (4.), Wahl (2.), Nachtrag (3.); Pauschale statt Menge × EP bei der 6.
    const abschnitt = (10 + 34) * 12.5 * 11 - 13 * 11;
    const erster = abschnitt - 11 * 11 - 12 * 11 - 15 * 11 + 1000;
    const alles = seiten.join(' ');
    expect(alles).toContain(`Summe 01 Abschnitt 1 ${erster.toLocaleString('de-DE', { minimumFractionDigits: 2 })}`);
    expect(alles).toContain((erster + 5 * abschnitt).toLocaleString('de-DE', { minimumFractionDigits: 2 }));
    expect(alles).toContain('pauschal');
    expect(alles).toContain('Nachtrag 1 (nicht in der Angebotssumme)');
    // jeder Übertrag ist kleiner als die Summe und wächst
    const folge = lvSeiten.flat();
    for (let i = 1; i < folge.length; i++) expect(folge[i]).toBeGreaterThanOrEqual(folge[i - 1]);
  });

  it('teilt einen überlangen Wert des Deckblatts auf mehrere Seiten, statt über die Fußzeile zu schreiben', async () => {
    const lv = musterLv();
    lv.kopf.projekt = Array.from({ length: 90 }, (_, i) => `Zeile ${i + 1}`).join('\n');
    const doc = await PDFDocument.load(await lvPdf(daten(lv, optionenFuer('langtext'))));
    const seiten = await seitenText(await doc.save());
    expect(seiten[0]).toContain('Zeile 1');
    expect(seiten[1]).toContain('Zeile 90');
  });
});

describe('Einstellungen „LV als PDF“', () => {
  it('ergänzt fehlende und ersetzt ungültige Angaben durch die Vorgabe', () => {
    expect(einstellungenAus({}).lvDruck).toEqual(VORGABE.lvDruck);
    const e = einstellungenAus({ lvDruck: { logo: 5, fusszeile: null, erklaerung: ['x'], logoInKopf: 'ja', bieterfelder: 'Firma' } });
    expect(e.lvDruck).toEqual(VORGABE.lvDruck);
    const g = einstellungenAus({ lvDruck: { logo: 'C:\\Logo.png', logoInKopf: false, bieterfelder: ['Firma', ''] } });
    expect(g.lvDruck).toMatchObject({ logo: 'C:\\Logo.png', logoInKopf: false, bieterfelder: ['Firma', ''], erklaerung: VORGABE.lvDruck.erklaerung });
  });
});

/** Muster zum Ansehen: LV_PDF_MUSTER=/pfad npx vitest run lvPdf */
describe.runIf(!!process.env.LV_PDF_MUSTER)('Muster', () => {
  it('schreibt Beispiel-PDFs', async () => {
    const { writeFileSync } = await import('node:fs');
    const lv = grossesLv();
    lv.kopf = {
      ...lv.kopf,
      bezeichnung: 'G13 Fliesenarbeiten',
      nummer: '13-01',
      datum: '2026-12-02',
      eroeffnung: '2026-12-20T10:00',
      bindefrist: '2027-01-31',
      vergabeart: 'Angebotsanfrage (privater Auftraggeber)',
      abgabeort: 'Musterbüro Architekten, Musterweg 2, 12345 Musterstadt',
    };
    for (const [name, o] of [
      ['langtext', optionenFuer('langtext')],
      ['kurztext', optionenFuer('kurztext')],
      ['blankett', optionenFuer('blankett')],
      ['bieter', { ...optionenFuer('langtext'), preise: 1 }],
    ] as [string, LvDruckOptionen][])
      writeFileSync(`${process.env.LV_PDF_MUSTER}/${name}.pdf`, await lvPdf(daten(lv, o)));
  });
});
