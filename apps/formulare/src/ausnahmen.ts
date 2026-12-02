/**
 * Bewusst ausgenommene Angaben: Eine Pflichtangabe, auf die die Bauaufsichtsbehörde im Einzelfall verzichtet, weil
 * sie zur Beurteilung nicht erforderlich ist (§ 1 Abs. 2 Satz 3 BauPrüfVO NRW; nicht beim Brandschutzkonzept großer
 * Sonderbauten, § 1 Abs. 2 Satz 4), lässt sich je Antrag aus der Vollständigkeitsprüfung nehmen – mit Begründung.
 * Sie zählt dann weder im Füllstand noch in „Was fehlt noch?“ und erscheint dort als „bewusst ausgenommen“. Gespeichert
 * wird im Antrag der Projektdatei (`antraege.<Fassung>.ausnahmen`), je Formular (Schlüssel nach formularSchluessel)
 * und Angabe (Kennung der Zähleinheit, siehe `Einheit.id` in profil.ts). Zurücknehmen löscht den Eintrag.
 *
 * Der Vordruck selbst bleibt unverändert (§ 1 Abs. 3 BauPrüfVO NRW i. V. m. Nr. 1.31 VV BauPrüfVO: Inhalt und
 * graphische Anordnung verbindlich): Druck und PDF zeigen die Ausnahme nicht. Die
 * Abstimmung mit der Behörde gehört deshalb ins Anschreiben bzw. in die Akte – die Begründung hier hält sie fest.
 */

export interface Ausnahme {
  /** warum die Angabe entfällt, z. B. „Abstimmung mit dem Bauamt Musterstadt am 02.12.2026“ */
  grund: string;
  /** Tag der Eintragung (JJJJ-MM-TT) */
  am: string;
  /** Titel der Angabe beim Eintragen – zum Wiedererkennen, auch wenn sich das Formular ändert */
  titel?: string;
}

/** je Formular (Schlüssel nach formularSchluessel) die Ausnahmen je Angabe (Kennung der Zähleinheit) */
export type Ausnahmen = Record<string, Record<string, Ausnahme>>;

/** Höchstlänge einer Begründung (ein Absatz – mehr gehört in die Akte) */
export const GRUND_MAX = 500;

/** Tag als JJJJ-MM-TT (auch für die übrigen Tage der Projektdatei) */
export const TAG = /^\d{4}-\d{2}-\d{2}$/;

/** Eine Ausnahme prüfen: ohne Begründung oder Tag keine */
export function ausnahmeAus(roh: unknown): Ausnahme | null {
  if (!roh || typeof roh !== 'object' || Array.isArray(roh)) return null;
  const o = roh as Record<string, unknown>;
  const grund = typeof o.grund === 'string' ? o.grund.trim().slice(0, GRUND_MAX) : '';
  if (!grund || typeof o.am !== 'string' || !TAG.test(o.am)) return null;
  const titel = typeof o.titel === 'string' && o.titel.trim() ? o.titel.trim() : undefined;
  return { grund, am: o.am, ...(titel ? { titel } : {}) };
}

/** Ausnahmen aus der Projektdatei lesen; Ungültiges entfällt, leere Formulare auch */
export function ausnahmenAus(roh: unknown): Ausnahmen {
  if (!roh || typeof roh !== 'object' || Array.isArray(roh)) return {};
  const out: Ausnahmen = {};
  for (const [formular, angaben] of Object.entries(roh as Record<string, unknown>)) {
    if (!formular || !angaben || typeof angaben !== 'object' || Array.isArray(angaben)) continue;
    const je: Record<string, Ausnahme> = {};
    for (const [id, a] of Object.entries(angaben as Record<string, unknown>)) {
      const x = ausnahmeAus(a);
      if (id && x) je[id] = x;
    }
    if (Object.keys(je).length) out[formular] = je;
  }
  return out;
}

/** Ausnahme setzen (null = zurücknehmen) – liefert eine Kopie; leere Formulare entfallen */
export function ausnahmeGesetzt(alle: Ausnahmen | undefined, formular: string, id: string, a: Ausnahme | null): Ausnahmen {
  const out: Ausnahmen = { ...alle };
  const je = { ...out[formular] };
  if (a) je[id] = a;
  else delete je[id];
  if (Object.keys(je).length) out[formular] = je;
  else delete out[formular];
  return out;
}

/** Die Ausnahmen eines Formulars (Groß-/Kleinschreibung des Schlüssels egal, wie bei den Zuordnungen) */
export function ausnahmenFuer(alle: Ausnahmen | undefined, formular: string): Record<string, Ausnahme> | undefined {
  if (!alle) return undefined;
  if (alle[formular]) return alle[formular];
  const k = formular.toLowerCase();
  const treffer = Object.keys(alle).find((x) => x.toLowerCase() === k);
  return treffer ? alle[treffer] : undefined;
}

/** Anzahl aller Ausnahmen */
export const ausnahmenAnzahl = (alle: Ausnahmen | undefined) => Object.values(alle ?? {}).reduce((n, je) => n + Object.keys(je).length, 0);

/** „02.12.2026“ aus „2026-12-02“ */
export const tagText = (am: string) => am.split('-').reverse().join('.');
