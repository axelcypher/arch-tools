import { DOKUMENT_AUS_VORLAGE, endungVon } from '@core/vorlagen/dokument';
import { nameAus } from './nummer';
import { sichererName } from './struktur';

/**
 * Vorlagen füllen: gemeinsam mit PERMIO in `@core/vorlagen/dokument` (Textdateien, Excel über die Vorlagen-Engine,
 * Word mit Kopf- und Fußzeilen; Office-Vorlagen werden zu Dokumenten). Hier nur, was ATLAS dazu braucht: die Namen
 * der Vorlagen im Projekt, die Muster-Vorlagen und die Platzhalter-Hilfe.
 */
export { alsDokument, DOKUMENT_AUS_VORLAGE, endungVon, fuelleDocx, fuelleText, fuelleVorlage } from '@core/vorlagen/dokument';

/* ---------- Dateinamen ---------- */

const PLATZHALTER_IM_NAMEN = /\{[^{}]+\}/;

/**
 * Dateiname einer Vorlage im Projekt.
 *  1. Gibt die Zuordnung einen Namen vor, gilt er.
 *  2. Enthält der Name der Vorlage selbst Platzhalter ({PROJEKT_KUERZEL} Projektblatt.md), werden nur diese ersetzt.
 *  3. Sonst gilt das Dateinamenschema für Vorlagen, z. B. „{PROJEKT_KUERZEL} {Name}“.
 * {Name} ist der Name der Vorlage ohne Endung (alt: {name}). Die Endung kommt immer von der Vorlage (Office-Vorlagen werden
 * zu Dokumenten) und wird angehängt, wenn das Muster sie nicht schon enthält.
 */
export function zielDateiname(vorlage: string, muster: string | undefined, schema: string, werte: Record<string, string | number>): string {
  const alt = endungVon(vorlage);
  const basis = alt ? vorlage.slice(0, -alt.length) : vorlage;
  const endung = DOKUMENT_AUS_VORLAGE[alt.toLowerCase()] ?? alt;
  const name = sichererName(nameAus(basis, werte));
  const m = muster?.trim() || (PLATZHALTER_IM_NAMEN.test(basis) ? '{Name}' : schema.trim() || '{Name}');
  let out = sichererName(nameAus(m, { ...werte, name }));
  if (alt && out.toLowerCase().endsWith(alt.toLowerCase()) && alt !== endung) out = out.slice(0, -alt.length);
  if (!out) out = name;
  return endung && !out.toLowerCase().endsWith(endung.toLowerCase()) ? `${out}${endung}` : out;
}

/* ---------- Muster-Vorlagen ---------- */

/**
 * Ausgangspunkt für einen eigenen Vorlagenordner. Die Vorlagen gehören nicht ins Tool: Diese Muster werden
 * einmal in einen Ordner geschrieben und dort durch die eigenen Dateien des Büros ersetzt oder ergänzt.
 * Der Vorlagenordner ist aufgebaut wie ein Projektordner – jede Datei landet am selben Ort im Projekt.
 */
export const MUSTER_VORLAGEN: { pfad: string; inhalt: string }[] = [
  {
    pfad: 'LIESMICH.txt',
    inhalt: `Vorlagenordner für die App ATLAS (Projektordner)
==========================================

Dieser Ordner ist aufgebaut wie ein Projektordner. Mit dem Preset "Alle Vorlagen" wird jede Datei beim
Anlegen eines Projekts an denselben Ort im Projektordner kopiert; diese Datei (LIESMICH.txt im Stamm) wird
nicht kopiert. Eigene Presets im Tool unter "Vorlagen" ordnen Dateien aus beliebigen Unterordnern einer
Stelle im Projekt zu und geben ihnen dort einen Namen nach dem Schema des Büros.

Platzhalter
-----------
In Datei- und Ordnernamen: {PROJEKT_KUERZEL}, {PROJEKT_KURZNAME}, {PROJEKT_VORHABEN}, {JAHR}, {DATUM}, {BEARBEITER}
(globale Variablen, gleich in allen Apps; alte Namen wie {nummer} gelten weiter)
In Textdateien, Excel (.xlsx) und Word (.docx): {{projekt.nummer}}, {{projekt.kurzname}}, {{projekt.name}},
{{projekt.adresse}}, {{bauherr.name}}, {{bauherr.adresse}}, {{projekt.bearbeiter}}, {{datum}} ...,
auch die globalen Variablen: {{PROJEKT_KUERZEL}}, {{DATUM:TT.MM.JJJJ}} ...
Die vollständige Liste zeigt das Tool unter "Vorlagen".

In Excel wird eine Zeile mit {{beteiligter.rolle}}, {{beteiligter.name}}, {{beteiligter.kontakt}} je
Beteiligtem wiederholt. In Word muss ein Platzhalter in einem Zug getippt sein.

Vorhandene Dateien im Projektordner werden nie überschrieben. Beim Aktualisieren eines Projekts werden nur
fehlende Dateien ergänzt.
`,
  },
  {
    pfad: '00 Projekt/{PROJEKT_KUERZEL} Projektblatt.md',
    inhalt: `# Projektblatt {{projekt.nummer}} – {{projekt.kurzname}}

| | |
|---|---|
| Projekt | {{projekt.name}} |
| Projektnummer | {{projekt.nummer}} |
| Bauvorhaben | {{projekt.adresse}} |
| Grundstück | {{grundstueck.flurtext}} |
| Bauherr | {{bauherr.name}} |
| Anschrift Bauherr | {{bauherr.adresse}} |
| E-Mail | {{bauherr.email}} |
| Telefon | {{bauherr.telefon}} |
| Leistungsphasen | {{projekt.leistungsphasen}} |
| Bearbeitung | {{projekt.bearbeiter}} |
| Angelegt | {{datum}} |

## Beteiligte

{{beteiligte}}

## Notizen

`,
  },
  {
    pfad: '02 Pläne/{PROJEKT_KUERZEL} Planliste.csv',
    inhalt: `﻿Projekt;{{projekt.nummer}} {{projekt.kurzname}}\r\nStand;{{datum}}\r\n\r\nPlannummer;Index;Titel;Maßstab;Format;Datum;Verfasser;Verteiler;Bemerkung\r\n`,
  },
  {
    pfad: '05 Protokolle/{PROJEKT_KUERZEL} Besprechungsprotokoll Vorlage.md',
    inhalt: `# Besprechungsprotokoll Nr. __

**Projekt:** {{projekt.nummer}} – {{projekt.name}}
**Bauvorhaben:** {{projekt.adresse}}
**Datum / Ort:**
**Teilnehmer:**
**Verteiler:**

| Nr. | Thema / Festlegung | zuständig | Termin |
|---|---|---|---|
| 1 | | | |

Aufgestellt: {{projekt.bearbeiter}}
`,
  },
];

/** Platzhalter für die Hilfe unter „Vorlagen“ */
export const PLATZHALTER_DOCS: { gruppe: string; zeilen: [string, string][] }[] = [
  {
    gruppe: 'In Datei- und Ordnernamen (einfache Klammern)',
    zeilen: [
      ['{PROJEKT_KUERZEL}, {PROJEKT_KURZNAME}, {PROJEKT_VORHABEN}', 'global: Projektnummer bzw. -kürzel, Kurzname, Bezeichnung des Vorhabens'],
      ['{JAHR}, {JAHR_KURZ}', 'global: Jahr, in dem das Projekt angelegt wurde (vier- bzw. zweistellig)'],
      ['{DATUM}, {DATUM:JJJJ-MM-TT}', 'global: Tag des Anlegens der Datei, JJMMTT bzw. im angegebenen Format – beim Aktualisieren gilt eine Datei mit anderem Datum als vorhanden'],
      ['{BEARBEITER}', 'global: Bearbeitung'],
      ['{Name}', 'nur hier: Name der Vorlage ohne Endung (nur Dateinamen im Projekt)'],
      ['{nummer}, {kürzel}, {kurzname}, {jahr}, {jj}, {datum}, {name} …', 'alte Namen – gelten weiter ({datum} wie bisher JJJJ-MM-TT); „Vorlage anpassen“ stellt auf die neuen um'],
    ],
  },
  {
    gruppe: 'In Vorlagen (doppelte Klammern)',
    zeilen: [
      ['{{projekt.nummer}}, {{projekt.kurzname}}', 'Projektnummer, Kurzname'],
      ['{{projekt.name}}, {{projekt.bezeichnung}}', 'Bezeichnung des Vorhabens (ohne Bezeichnung der Kurzname)'],
      ['{{projekt.adresse}}, {{projekt.strasse}}, {{projekt.plz}}, {{projekt.ort}}', 'Adresse des Bauvorhabens'],
      ['{{grundstueck.gemarkung}}, {{grundstueck.flur}}, {{grundstueck.flurstueck}}, {{grundstueck.flurtext}}, {{grundstueck.flaeche}}', 'Grundstück'],
      ['{{bauherr.name}}, {{bauherr.adresse}}, {{bauherr.email}}, {{bauherr.telefon}}', 'Bauherr'],
      ['{{projekt.aktenzeichen}}', 'Aktenzeichen der Bauaufsicht'],
      ['{{projekt.bearbeiter}}, {{projekt.leistungsphasen}}, {{projekt.ordner}}', 'Bearbeitung, Leistungsphasen, Name des Projektordners'],
      ['{{datum}}, {{datum.iso}}, {{jahr}}', 'Datum des Anlegens'],
      [
        '{{PROJEKT_KUERZEL}}, {{PROJEKT_KURZNAME}}, {{PROJEKT_VORHABEN}}, {{BEARBEITER}}, {{DATUM}}, {{JAHR}}, {{JAHR_KURZ}}',
        'globale Variablen wie in den Namen; Datum mit Format z. B. {{DATUM:TT.MM.JJJJ}}',
      ],
      ['{{beteiligte}}', 'alle Beteiligten, je Zeile „Rolle: Name (Kontakt)“'],
      ['{{beteiligter.rolle}}, {{beteiligter.name}}, {{beteiligter.kontakt}}', 'nur Excel: Zeile je Beteiligtem'],
      ['{{lph.nr}}, {{lph.name}}', 'nur Excel: Zeile je Leistungsphase'],
    ],
  },
];
