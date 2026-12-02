import { describe, expect, it } from 'vitest';
import { dateiTyp, endung, groesseText, inhalt, pfadTeile, sortieren, suchen, suiteApps, symbolFuer, unterordner, versteckt } from './browser';
import type { Eintrag } from './dateisystem';

/** Projektordner zum Durchsehen – erfundene Namen */
const E: Eintrag[] = [
  { pfad: '01 Grundlagen', ordner: true, groesse: 0 },
  { pfad: '02 Pläne', ordner: true, groesse: 0 },
  { pfad: '02 Pläne/Entwurf', ordner: true, groesse: 0 },
  { pfad: '02 Pläne/Entwurf/Grundriss EG.pdf', ordner: false, groesse: 2_500_000, geaendert: 3000 },
  { pfad: '02 Pläne/Entwurf/~$Grundriss.docx', ordner: false, groesse: 1 },
  { pfad: '02 Pläne/Plan 10.dwg', ordner: false, groesse: 5000, geaendert: 2000 },
  { pfad: '02 Pläne/Plan 9.dwg', ordner: false, groesse: 6000, geaendert: 1000 },
  { pfad: '02 Pläne/Thumbs.db', ordner: false, groesse: 10 },
  { pfad: '03 Berechnungen/Flächen/2026-014 EFH.oap', ordner: false, groesse: 1024 },
  { pfad: '03 Berechnungen', ordner: true, groesse: 0 },
  { pfad: 'Notiz.txt', ordner: false, groesse: 0 },
];

describe('Projektbrowser: Modell', () => {
  it('Inhalt eines Ordners ohne versteckte Dateien von Office und Windows', () => {
    expect(inhalt(E, '').map((e) => e.name)).toEqual(['01 Grundlagen', '02 Pläne', '03 Berechnungen', 'Notiz.txt']);
    expect(inhalt(E, '02 Pläne').map((e) => e.name)).toEqual(['Entwurf', 'Plan 10.dwg', 'Plan 9.dwg']);
    expect(inhalt(E, '02 Pläne/Entwurf').map((e) => e.name)).toEqual(['Grundriss EG.pdf']);
    expect(versteckt('~$Brief.docx')).toBe(true);
    expect(versteckt('desktop.ini')).toBe(true);
    expect(versteckt('.DS_Store')).toBe(true);
    expect(versteckt('Brief.docx')).toBe(false);
  });

  it('Suche mit Unterordnern: jedes Wort im Namen, ohne Rücksicht auf Groß- und Kleinschreibung; leer = Inhalt', () => {
    expect(suchen(E, '', 'grundriss').map((e) => e.pfad)).toEqual(['02 Pläne/Entwurf/Grundriss EG.pdf']);
    expect(suchen(E, '', 'PLAN dwg').map((e) => e.name)).toEqual(['Plan 10.dwg', 'Plan 9.dwg']);
    // nur unterhalb des Ordners – „02 Pläne“ selbst passt nicht auf „02 Pläne/“
    expect(suchen(E, '03 Berechnungen', 'pl')).toEqual([]);
    expect(suchen(E, '02 Pläne', '  ').map((e) => e.name)).toEqual(inhalt(E, '02 Pläne').map((e) => e.name));
    // Ordnerpräfix ohne Verwechslung: „02 Pläne“ findet nichts in „02 Pläne alt“
    expect(suchen([...E, { pfad: '02 Pläne alt/Plan.dwg', ordner: false, groesse: 1 }], '02 Pläne', 'plan.dwg')).toEqual([]);
  });

  it('Sortierung: Ordner zuerst, Namen mit Zahlen natürlich, Größe und Datum absteigend umkehrbar', () => {
    const liste = inhalt(E, '02 Pläne');
    expect(sortieren(liste, { spalte: 'name', ab: false }).map((e) => e.name)).toEqual(['Entwurf', 'Plan 9.dwg', 'Plan 10.dwg']);
    expect(sortieren(liste, { spalte: 'name', ab: true }).map((e) => e.name)).toEqual(['Entwurf', 'Plan 10.dwg', 'Plan 9.dwg']);
    expect(sortieren(liste, { spalte: 'groesse', ab: true }).map((e) => e.name)).toEqual(['Entwurf', 'Plan 9.dwg', 'Plan 10.dwg']);
    expect(sortieren(liste, { spalte: 'geaendert', ab: false }).map((e) => e.name)).toEqual(['Entwurf', 'Plan 9.dwg', 'Plan 10.dwg']);
    // die Liste selbst bleibt unverändert
    expect(liste.map((e) => e.name)).toEqual(['Entwurf', 'Plan 10.dwg', 'Plan 9.dwg']);
  });

  it('Ordnerbaum und Pfadleiste', () => {
    expect(unterordner(E, '')).toEqual(['01 Grundlagen', '02 Pläne', '03 Berechnungen']);
    expect(unterordner(E, '02 Pläne')).toEqual(['02 Pläne/Entwurf']);
    expect(pfadTeile('2026-014 EFH', '02 Pläne/Entwurf')).toEqual([
      { name: '2026-014 EFH', pfad: '' },
      { name: '02 Pläne', pfad: '02 Pläne' },
      { name: 'Entwurf', pfad: '02 Pläne/Entwurf' },
    ]);
    expect(pfadTeile('2026-014 EFH', '')).toEqual([{ name: '2026-014 EFH', pfad: '' }]);
  });

  it('Dateiarten: Projektdatei für QUADRIO, TERRIO und NUMIO, LV für FABRIO, sonst das Standardprogramm', () => {
    expect(suiteApps('2026-014 EFH.OAP').map((a) => a.id)).toEqual(['flaechenrechner', 'grz', 'kosten']);
    expect(suiteApps('Rohbau.aslv').map((a) => a.id)).toEqual(['ava']);
    expect(suiteApps('Rohbau.oalv').map((a) => a.id)).toEqual(['ava']);
    expect(suiteApps('Grundriss.pdf')).toEqual([]);
    expect(suiteApps('oap')).toEqual([]);
    expect(endung('archiv.tar.GZ')).toBe('gz');
    expect(endung('.gitignore')).toBe('gitignore');
    expect(endung('ohne')).toBe('');
  });

  it('Typ, Symbol, Größe wie im Explorer', () => {
    expect(dateiTyp({ name: 'a.oap', ordner: false })).toBe('Projektdatei');
    expect(dateiTyp({ name: 'a.xyz', ordner: false })).toBe('XYZ-Datei');
    expect(dateiTyp({ name: 'README', ordner: false })).toBe('Datei');
    expect(dateiTyp({ name: 'Pläne', ordner: true })).toBe('Ordner');
    expect(symbolFuer({ name: 'Foto.JPG', ordner: false })).toBe('bild');
    expect(symbolFuer({ name: 'Kosten.xlsx', ordner: false })).toBe('tabelle');
    expect(symbolFuer({ name: 'x', ordner: true })).toBe('ordner');
    expect(groesseText({ ordner: true, groesse: 99 })).toBe('');
    expect(groesseText({ ordner: false, groesse: 0 })).toBe('0 KB');
    expect(groesseText({ ordner: false, groesse: 1 })).toBe('1 KB');
    expect(groesseText({ ordner: false, groesse: 1024 * 1024 * 3.45 })).toBe('3,5 MB');
    expect(groesseText({ ordner: false, groesse: 1024 ** 3 * 2 })).toBe('2 GB');
  });
});
