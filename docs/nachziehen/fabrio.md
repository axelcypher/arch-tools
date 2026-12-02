# FABRIO (`apps/ava`): aus dem Designsystem nachziehen

Offene Punkte aus der Designrichtlinie ([docs/design.md](../design.md)) für diese App. Neue Punkte trägt das
Designsystem ein. Erledigte Punkte löscht die App in ihrem eigenen PR (löschen, nicht abhaken). Dateiangaben beziehen
sich auf den Stand beim Eintragen.

- **Projektwahl als Überlagerung:** Die Projektwahl ersetzt die ganze Oberfläche statt sie zu überlagern wie in den
  anderen Apps (`apps/ava/src/App.tsx`, Zweig `projekteOffen || !projekt`).
- **LV-Dateibefehle im Kartenkopf:** „LV ▾“ (Neu, GAEB-Import, Drucken) steht im Kopf der LV-Karte; Dateibefehle
  gehören nach design.md unter „Datei“ (`apps/ava/src/components/GewerkAnsicht.tsx`).
