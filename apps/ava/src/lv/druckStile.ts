/** Stile der LV-PDF (ohne pdf-lib, damit die Einstellungen sie ohne den PDF-Code einbinden können) */

export type LvDruckStil = 'klassisch' | 'modern';

export const DRUCK_STILE: { id: LvDruckStil; name: string; text: string }[] = [
  { id: 'klassisch', name: 'Klassisch', text: 'Helvetica, Kopfzeile mit Projekt und LV-Bezeichnung, Menge und Preise in Spalten' },
  { id: 'modern', name: 'Modern', text: 'großes Projektkürzel, gesperrter Titel, Menge und Preise unter dem Text, jeder Titel auf neuer Seite' },
];
