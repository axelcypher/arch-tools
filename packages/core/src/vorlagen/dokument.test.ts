import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { createProject } from '../model';
import { globaleWerte } from '../platzhalter';
import { alsDokument, dokumentArt, dokumentDateiname, dokumentVorlagen, freierDokumentname, fuelleVorlage, offenePlatzhalter, projektKontext, vorlagenName } from './dokument';

const TAG = new Date(2026, 11, 2);
const werte = (kuerzel = 'BS9') => globaleWerte({ projektcode: kuerzel, kurzname: 'EFH Musterweg', datum: TAG });

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
function word(text: string, kopf = '', vorlage = false): Uint8Array {
  const typ = vorlage ? 'wordprocessingml.template.main+xml' : 'wordprocessingml.document.main+xml';
  return zipSync({
    '[Content_Types].xml': strToU8(`<?xml version="1.0"?><Types><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.${typ}"/></Types>`),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`),
    ...(kopf ? { 'word/header1.xml': strToU8(`<?xml version="1.0"?><w:hdr ${W}><w:p><w:r><w:t>${kopf}</w:t></w:r></w:p></w:hdr>`) } : {}),
  });
}

function projekt() {
  const p = createProject('Neubau eines Einfamilienhauses');
  p.meta = {
    ...p.meta,
    projektcode: 'BS9',
    kurzname: 'EFH Musterweg',
    vorhaben: 'Neubau eines Einfamilienhauses',
    aktenzeichen: '63/2026/0815',
    adresse: { strasse: 'Musterweg 9', plz: '59494', ort: 'Soest' },
    bauherr: { name: 'Erika Beispiel', adresse: { strasse: 'Hauptstraße 1', plz: '59494', ort: 'Soest' }, kontakte: [{ art: 'email', wert: 'erika@example.com' }] },
    bearbeiter: 'TP',
    leistungsphasen: [1, 2, 3, 4],
    beteiligte: [{ rolle: 'Statik', name: 'Ingenieurbüro Muster', kontakt: 'statik@example.org' }],
  };
  return p;
}

describe('Dokumentname aus dem Schema für Vorlagen', () => {
  it('Kürzel und eingegebener Name, Endung von der Vorlage; Office-Vorlagen werden zu Dokumenten', () => {
    expect(dokumentDateiname('Erläuterung.dotx', 'Erläuterung Stellplätze', '{PROJEKT_KUERZEL} {Name}', werte())).toBe('BS9 Erläuterung Stellplätze.docx');
    expect(dokumentDateiname('Kosten.xltx', 'Kostenschätzung', '{PROJEKT_KUERZEL} {Name}', werte())).toBe('BS9 Kostenschätzung.xlsx');
    expect(dokumentDateiname('Brief.docx', 'Brief Bauherr', '{PROJEKT_KUERZEL} {DATUM} {Name}', werte())).toBe('BS9 261202 Brief Bauherr.docx');
  });

  it('das Kürzel steht nicht doppelt, wenn der Name schon damit beginnt', () => {
    expect(dokumentDateiname('Erläuterung.docx', 'BS9 Erläuterung', '{PROJEKT_KUERZEL} {Name}', werte())).toBe('BS9 Erläuterung.docx');
    expect(dokumentDateiname('Erläuterung.docx', 'bs9_Erläuterung', '{PROJEKT_KUERZEL} {Name}', werte())).toBe('BS9 Erläuterung.docx');
    // nur ein ganzes Wort zählt: „BS90“ ist ein anderer Name
    expect(dokumentDateiname('Erläuterung.docx', 'BS90 Notiz', '{PROJEKT_KUERZEL} {Name}', werte())).toBe('BS9 BS90 Notiz.docx');
    // nur das Kürzel eingegeben: nicht „BS9 BS9“
    expect(dokumentDateiname('Erläuterung.docx', 'BS9', '{PROJEKT_KUERZEL} {Name}', werte())).toBe('BS9.docx');
  });

  it('unzulässige Zeichen entfallen, alte Namen gelten, ohne {Name} wird er angehängt, leer ohne Namen', () => {
    expect(dokumentDateiname('a.docx', 'Antwort: Nachforderung?', '{PROJEKT_KUERZEL} {Name}', werte())).toBe('BS9 Antwort Nachforderung.docx');
    expect(dokumentDateiname('a.docx', 'Notiz', '{kürzel} {name}', werte())).toBe('BS9 Notiz.docx');
    expect(dokumentDateiname('a.docx', 'Notiz', '{PROJEKT_KUERZEL}', werte())).toBe('BS9 Notiz.docx');
    expect(dokumentDateiname('a.docx', '   ', '{PROJEKT_KUERZEL} {Name}', werte())).toBe('');
    // leeres Kürzel: kein Trenner am Anfang
    expect(dokumentDateiname('a.docx', 'Notiz', '{PROJEKT_KUERZEL} {Name}', werte(''))).toBe('Notiz.docx');
  });

  it('freier Name im Ordner: „Name (2)“, „Name (3)“ … ohne Rücksicht auf Groß-/Kleinschreibung', () => {
    expect(freierDokumentname(['Andere.docx'], 'BS9 Notiz.docx')).toBe('BS9 Notiz.docx');
    expect(freierDokumentname(['bs9 notiz.docx'], 'BS9 Notiz.docx')).toBe('BS9 Notiz (2).docx');
    expect(freierDokumentname(['BS9 Notiz.docx', 'BS9 Notiz (2).docx'], 'BS9 Notiz.docx')).toBe('BS9 Notiz (3).docx');
  });
});

describe('Vorlagen im Vorlagenordner', () => {
  it('nur Word und Excel, ohne Sperrdateien und Verstecktes, nach Ordner und Name; Vorschlag ohne Platzhalter', () => {
    const liste = dokumentVorlagen([
      { pfad: 'Word', ordner: true },
      { pfad: 'Word/Erläuterung.dotx', ordner: false, geaendert: 5 },
      { pfad: 'Word/~$läuterung.dotx', ordner: false },
      { pfad: 'Word/{PROJEKT_KUERZEL} Brief Bauherr.docx', ordner: false },
      { pfad: 'Excel/Kosten 10.xltx', ordner: false },
      { pfad: 'Excel/Kosten 9.xlsx', ordner: false },
      { pfad: 'Excel/Makro.xlsm', ordner: false },
      { pfad: '.alt/Alt.docx', ordner: false },
      { pfad: 'LIESMICH.txt', ordner: false },
      { pfad: 'Plan.pdf', ordner: false },
    ]);
    expect(liste.map((v) => v.pfad)).toEqual(['Excel/Kosten 9.xlsx', 'Excel/Kosten 10.xltx', 'Word/{PROJEKT_KUERZEL} Brief Bauherr.docx', 'Word/Erläuterung.dotx']);
    expect(liste.map((v) => v.art)).toEqual(['excel', 'excel', 'word', 'word']);
    expect(liste[2]).toMatchObject({ datei: '{PROJEKT_KUERZEL} Brief Bauherr.docx', ordner: 'Word', name: 'Brief Bauherr' });
    expect(liste[3].geaendert).toBe(5);
    expect(vorlagenName('Notiz {DATUM}.docx')).toBe('Notiz');
    expect(dokumentArt('a.DOTX')).toBe('word');
    expect(dokumentArt('a.docm')).toBeNull();
    expect(dokumentArt('a.xlsm')).toBeNull();
  });
});

describe('Füllen mit den Projektdaten', () => {
  it('Word aus .dotx: Platzhalter im Text und im Kopf, Inhaltstyp eines Dokuments, Aktenzeichen und Beteiligte', async () => {
    const ctx = projektKontext(projekt(), { ordner: 'BS9 Musterweg', date: TAG });
    const vorlage = word('{{projekt.adresse}} · {{bauherr.name}} · Az. {{projekt.aktenzeichen}} · {{DATUM:TT.MM.JJJJ}} · {{unbekannt}}', '{{PROJEKT_KUERZEL}} {{projekt.ordner}}', true);
    const daten = await fuelleVorlage('BS9 Erläuterung.docx', alsDokument('Erläuterung.dotx', vorlage), ctx);
    const zip = unzipSync(daten);
    expect(strFromU8(zip['word/document.xml'])).toContain('Musterweg 9, 59494 Soest · Erika Beispiel · Az. 63/2026/0815 · 02.12.2026 · {{unbekannt}}');
    expect(strFromU8(zip['word/header1.xml'])).toContain('BS9 BS9 Musterweg');
    expect(strFromU8(zip['[Content_Types].xml'])).toContain('wordprocessingml.document.main+xml');
    expect(ctx.scalars.beteiligte).toBe('Statik: Ingenieurbüro Muster (statik@example.org)');
    expect(ctx.scalars['projekt.leistungsphasen']).toBe('1, 2, 3, 4');
    expect(ctx.collections.lph.map((r) => r.nr)).toEqual([1, 2, 3, 4]);
    expect(offenePlatzhalter(daten)).toEqual(['{{unbekannt}}']);
  });

  it('offene Platzhalter: jeder einmal, auch aus Kopfzeilen; Unlesbares ergibt keine', () => {
    expect(offenePlatzhalter(word('{{a}} {{ b }} {{a}}', '{{c}}'))).toEqual(['{{a}}', '{{b}}', '{{c}}']);
    expect(offenePlatzhalter(new Uint8Array([1, 2, 3]))).toEqual([]);
  });
});
