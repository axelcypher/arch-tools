/**
 * Kostenverfolgung nach DIN 276 über alle LV des Projekts: je Kostengruppe die Kostenberechnung (festgehaltener Stand
 * aus NUMIO in derselben Projektdatei), der Kostenvoranschlag (bepreistes LV, Kostenansatz), der Kostenanschlag
 * (Aufträge) und das bisher Abgerechnete (Aufmaß) – dazu die Prognose: je Position der Auftragswert, solange nicht
 * vergeben der Kostenansatz.
 *
 * Die Kostengruppe kommt von der Position, sonst vom Gewerk (Angabe „Kostengruppe“ des Gewerks). Beträge netto; mit
 * `brutto` je LV mit dessen Umsatzsteuer.
 */

import type { KostenStand } from '@core/model';
import { istKg, kg1, kg2, KG_ERSTE_EBENE, kgName } from '@core/din276';
import type { Lv } from '../lv/modell';
import { positionen, zaehltInSumme } from '../lv/modell';
import { gesamtbetrag, rund2, summen } from '../lv/rechnen';
import type { Aufmass } from './aufmass';
import { abrechnung } from './aufmass';

export interface LvQuelle {
  gewerk: string;
  /** Dateiname bzw. Pfad (für die Liste der Grundlagen) */
  name: string;
  lv: Lv;
  aufmass: Aufmass;
  /** Kostengruppe des Gewerks (Vorgabe für Positionen ohne eigene) */
  gewerkKg?: string;
}

export interface Werte {
  /** Kostenvoranschlag: Kostenansatz des LV (ohne Bedarfs-, Wahl- und Nachtragspositionen) */
  kv: number;
  /** Kostenanschlag: Auftragswert (nach Nachlass) mit beauftragten Nachträgen (ohne Nachlass, wie auf dem Tab Auftrag) */
  ka: number;
  /** abgerechnet laut Aufmaß (bis zur Schlussrechnung bzw. zum letzten Stand, zu Auftragspreisen) */
  abgerechnet: number;
  /** je Position der Auftragswert (ohne Auftrag der Kostenansatz), mindestens das Abgerechnete */
  prognose: number;
}

export interface KgZeile extends Werte {
  kg: string;
  ebene: 1 | 2 | 3;
  name: string;
  /** Vergleichswert aus dem festgehaltenen Stand (nur 1. und 2. Ebene; null = im Stand nicht enthalten) */
  kb: number | null;
  /** Teil der Prognose, der mangels LV aus dem Stand fortgeschrieben ist */
  fortgeschrieben: number;
  /** keine Position in dieser Gruppe – die Prognose ist ganz fortgeschrieben */
  ohneLv: boolean;
  /** Prognose − Vergleichswert; null ohne Vergleichswert oder ohne LV */
  abweichung: number | null;
  /** der Stand hält die Gruppe nur in der 1. Ebene fest: nicht ausgeschriebene Gewerke lassen sich nicht fortschreiben */
  nurErsteEbene: boolean;
}

export interface KostenVerfolgung {
  zeilen: KgZeile[];
  /** Positionen ohne Kostengruppe (weder an der Position noch am Gewerk) */
  ohneKg: Werte & { positionen: number };
  /** Summe über alle LV und die fortgeschriebenen Gruppen; `kb` über alle Gruppen der 1. Ebene des Stands */
  summe: Werte & { kb: number | null; fortgeschrieben: number; abweichung: number | null; unsicher: boolean };
  /** LV ohne vermerkten Auftrag (Prognose = Kostenansatz) */
  nichtVergeben: string[];
}

const leer = (): Werte => ({ kv: 0, ka: 0, abgerechnet: 0, prognose: 0 });
const addiere = (a: Werte, b: Partial<Werte>) => {
  a.kv += b.kv ?? 0;
  a.ka += b.ka ?? 0;
  a.abgerechnet += b.abgerechnet ?? 0;
  a.prognose += b.prognose ?? 0;
};
const gerundet = <T extends Werte>(w: T): T => ({ ...w, kv: rund2(w.kv), ka: rund2(w.ka), abgerechnet: rund2(w.abgerechnet), prognose: rund2(w.prognose) });

/** Kostengruppe aus einer Angabe wie „345“, „345 Innenwandbekleidungen“ oder „330.1“; '' = keine */
export function kgAus(angabe: unknown): string {
  const m = typeof angabe !== 'string' ? null : angabe.trim().match(/^([1-8]\d\d)(?!\d)/);
  return m && istKg(m[1]) ? m[1] : '';
}

/**
 * Werte eines LV je Kostengruppe (Schlüssel: KG wie angegeben, '' = ohne).
 *
 * Abgerechnet wird bis zum Stand der Schlussrechnung, sonst bis zum letzten Stand. Die Prognose je Position ist der
 * Auftragswert (ohne Auftrag der Kostenansatz), mindestens aber das Abgerechnete; mit Schlussrechnung das Abgerechnete.
 * Abgerechnete Bedarfs- und Wahlpositionen zählen mit ihrem Auftragswert; eine Grundposition, deren Wahlposition
 * abgerechnet ist, entfällt.
 */
export function lvWerte(q: LvQuelle, brutto = false): { je: Map<string, Werte>; positionenOhneKg: number } {
  const { lv } = q;
  const faktorUst = brutto ? 1 + lv.kopf.mwst / 100 : 1;
  const auftrag = lv.auftrag;
  const bieter = auftrag ? lv.bieter.find((b) => b.id === auftrag.bieterId) : undefined;
  const nachlass = 1 + (bieter?.nachlass ?? 0) / 100;
  const s = auftrag ? summen(lv) : null;
  // verhandelte Auftragssumme: die Positionen des Hauptauftrags im Verhältnis zur gerechneten Summe (Nachträge nicht);
  // die gerechnete Summe enthält den Nachlass schon
  let faktorAuftrag = nachlass;
  if (auftrag?.summeNetto != null) {
    const netto = s?.bieter.get(auftrag.bieterId)?.netto ?? 0;
    if (netto) faktorAuftrag = (nachlass * auftrag.summeNetto) / netto;
  }
  // beauftragte Nachträge wie auf dem Tab Auftrag: ohne Nachlass; ein von Hand eingetragener Betrag geht der Summe
  // seiner Positionen vor (die Positionen werden im Verhältnis angepasst)
  const faktorNachtrag = new Map<number, number>();
  const nachtragOhnePositionen: number[] = [];
  for (const n of lv.nachtraege) {
    if (n.status !== 'beauftragt' || !auftrag) continue;
    const summe = s?.nachtraege.get(n.nr) ?? 0;
    if (n.betrag == null || !Number.isFinite(n.betrag)) faktorNachtrag.set(n.nr, 1);
    else if (summe) faktorNachtrag.set(n.nr, n.betrag / summe);
    else if (n.betrag) nachtragOhnePositionen.push(n.betrag);
  }
  const schluss = q.aufmass.staende.find((s) => s.schluss)?.nr;
  const bis = schluss ?? Math.max(0, ...q.aufmass.staende.map((s) => s.nr));
  const abgerechnet = new Map<string, number>();
  const gewaehlteGrund = new Set<string>();
  if (bis > 0)
    for (const z of abrechnung(lv, q.aufmass, bis)) {
      if (!z.betrag) continue;
      abgerechnet.set(z.pos.id, z.betrag);
      if (z.pos.positionsart === 'wahl' && z.pos.bezug) gewaehlteGrund.add(z.pos.bezug);
    }

  const je = new Map<string, Werte>();
  let positionenOhneKg = 0;
  for (const { pos } of positionen(lv)) {
    const zaehlt = zaehltInSumme(pos.positionsart);
    const abg = abgerechnet.get(pos.id);
    if (!zaehlt && abg === undefined) continue;
    const kg = kgAus(pos.kostengruppe) || kgAus(q.gewerkKg);
    if (!kg) positionenOhneKg++;
    const faktor = pos.nachtrag ? (faktorNachtrag.get(pos.nachtrag) ?? 1) : faktorAuftrag;
    const imAuftrag = !pos.nachtrag || faktorNachtrag.has(pos.nachtrag);
    const kostenansatz = gesamtbetrag(pos, 0) ?? 0;
    const auftragswert = auftrag && imAuftrag ? (gesamtbetrag(pos, auftrag.bieterId) ?? 0) * faktor : 0;
    const kv = zaehlt && !pos.nachtrag ? kostenansatz : 0;
    const ka = zaehlt ? auftragswert : 0;
    const a = (abg ?? 0) * (auftrag ? faktor : 1);
    const basis = gewaehlteGrund.has(pos.id) ? 0 : auftrag ? auftragswert : pos.nachtrag ? 0 : kostenansatz;
    const prognose = schluss ? a : Math.max(basis, a);
    const w = je.get(kg) ?? leer();
    addiere(w, { kv: kv * faktorUst, ka: ka * faktorUst, abgerechnet: a * faktorUst, prognose: prognose * faktorUst });
    je.set(kg, w);
  }
  // Nachträge nur mit Betrag (ohne Positionen): Kostengruppe des Gewerks
  for (const betrag of nachtragOhnePositionen) {
    const kg = kgAus(q.gewerkKg);
    const w = je.get(kg) ?? leer();
    addiere(w, { ka: betrag * faktorUst, prognose: betrag * faktorUst });
    je.set(kg, w);
  }
  return { je, positionenOhneKg };
}

/** Vergleichswerte je Kostengruppe aus einem festgehaltenen Stand (Mittelwert der Bandbreite, ohne Kostenrisiken) */
export function kbAusStand(stand: KostenStand | null | undefined, brutto = false): Map<string, number> {
  const m = new Map<string, number>();
  if (!stand || typeof stand.summen !== 'object' || !stand.summen) return m;
  // die Stände halten die Kosten netto fest; brutto mit dem Verhältnis des Stands
  const netto = stand.gesamtNetto?.[1];
  const bruttoSumme = stand.gesamtBrutto?.[1];
  const faktor = brutto && typeof netto === 'number' && netto && typeof bruttoSumme === 'number' && Number.isFinite(bruttoSumme / netto) ? bruttoSumme / netto : 1;
  for (const [kg, spanne] of Object.entries(stand.summen)) {
    const mittel = Array.isArray(spanne) ? spanne[1] : undefined;
    if (istKg(kg) && kg[2] === '0' && typeof mittel === 'number' && Number.isFinite(mittel)) m.set(kg, rund2(mittel * faktor));
  }
  return m;
}

/** Festgehaltene Stände, die als Vergleich taugen – Kostenberechnung zuerst, dann Kostenschätzung, dann die übrigen; je Stufe die jüngsten zuerst */
export function kbStaende(staende: unknown): KostenStand[] {
  const rang = (s: KostenStand) => (s.stufe === 'berechnung' ? 0 : s.stufe === 'schaetzung' ? 1 : 2);
  return (Array.isArray(staende) ? staende : [])
    .filter((s): s is KostenStand => !!s && typeof s === 'object' && typeof s.id === 'string' && typeof s.datum === 'string' && !!s.summen && typeof s.summen === 'object')
    .sort((a, b) => rang(a) - rang(b) || b.datum.localeCompare(a.datum));
}

/**
 * Kostenverfolgung über alle LV, gegliedert in 1., 2. und 3. Ebene. Gruppen des Stands ohne LV (noch nicht
 * ausgeschrieben, z. B. Baunebenkosten) gehen mit ihrem Vergleichswert in die Prognose ein und zeigen keine Abweichung –
 * sonst erschienen sie als Einsparung.
 */
export function kostenVerfolgung(quellen: LvQuelle[], kbStand: KostenStand | null, brutto = false): KostenVerfolgung {
  const je = new Map<string, Werte>();
  const ohneKg = { ...leer(), positionen: 0 };
  const nichtVergeben: string[] = [];
  for (const q of quellen) {
    if (!q.lv.auftrag) nichtVergeben.push(q.name);
    const r = lvWerte(q, brutto);
    ohneKg.positionen += r.positionenOhneKg;
    for (const [kg, w] of r.je) {
      if (!kg) addiere(ohneKg, w);
      else {
        const x = je.get(kg) ?? leer();
        addiere(x, w);
        je.set(kg, x);
      }
    }
  }
  const kb = kbAusStand(kbStand, brutto);
  const lvKgs = [...je.keys()];
  const summeAuf = (pruefe: (kg: string) => boolean) => {
    const s = leer();
    for (const [kg, w] of je) if (pruefe(kg)) addiere(s, w);
    return gerundet(s);
  };
  const zeile = (kg: string, ebene: 1 | 2 | 3, w: Werte, fortgeschrieben = 0, nurErsteEbene = false): KgZeile => {
    const ohneLv = !lvKgs.some((x) => (ebene === 1 ? kg1(x) : ebene === 2 ? kg2(x) : x) === kg);
    const b = ebene < 3 ? (kb.get(kg) ?? null) : null;
    const prognose = rund2(w.prognose + fortgeschrieben);
    return {
      ...w,
      prognose,
      kg,
      ebene,
      name: kgName(kg),
      kb: b,
      fortgeschrieben: rund2(fortgeschrieben),
      ohneLv,
      abweichung: b === null || ohneLv ? null : rund2(prognose - b),
      nurErsteEbene,
    };
  };

  const zeilen: KgZeile[] = [];
  const ersteEbene = KG_ERSTE_EBENE.filter((k) => lvKgs.some((kg) => kg1(kg) === k) || [...kb.keys()].some((kg) => kg1(kg) === k));
  let kbSumme = 0;
  let fortSumme = 0;
  const ersteZeilen: KgZeile[] = [];
  for (const k1 of ersteEbene) {
    const zweite = [...new Set([...lvKgs.map(kg2), ...[...kb.keys()].map(kg2)])].filter((k) => k && kg1(k) === k1).sort();
    const kbZweite = zweite.filter((k) => kb.has(k));
    const hatLv = (k2: string) => lvKgs.some((kg) => kg2(kg) === k2);
    const hatLv1 = lvKgs.some((kg) => kg1(kg) === k1);
    const kb1 = kb.get(k1) ?? (kbZweite.length ? kbZweite.reduce((n, k) => n + kb.get(k)!, 0) : null);
    // fortschreiben: Gruppen der 2. Ebene des Stands ohne LV; ohne jedes LV die ganze Gruppe
    let fort = 0;
    if (kb1 !== null) {
      if (!hatLv1) fort = kb1;
      else {
        fort = kbZweite.filter((k) => !hatLv(k)).reduce((n, k) => n + kb.get(k)!, 0);
        // nicht weiter gegliederter Rest der Gruppe im Stand, sofern kein LV direkt auf der 1. Ebene steht
        const rest = kb1 - kbZweite.reduce((n, k) => n + kb.get(k)!, 0);
        if (kbZweite.length && rest > 0.005 && !lvKgs.some((kg) => kg1(kg) === k1 && !kg2(kg))) fort += rest;
      }
      kbSumme += kb1;
    }
    fortSumme += fort;
    const z1 = zeile(
      k1,
      1,
      summeAuf((kg) => kg1(kg) === k1),
      fort,
      hatLv1 && kb1 !== null && !kbZweite.length,
    );
    if (z1.kb === null && kb1 !== null) {
      z1.kb = rund2(kb1);
      z1.abweichung = z1.ohneLv ? null : rund2(z1.prognose - z1.kb);
    }
    zeilen.push(z1);
    ersteZeilen.push(z1);
    for (const k2 of zweite) {
      zeilen.push(
        zeile(
          k2,
          2,
          summeAuf((kg) => kg2(kg) === k2),
          !hatLv(k2) ? (kb.get(k2) ?? 0) : 0,
        ),
      );
      for (const k3 of lvKgs.filter((kg) => kg2(kg) === k2 && kg !== k2).sort()) zeilen.push(zeile(k3, 3, gerundet({ ...je.get(k3)! })));
    }
  }
  // Summe aus den gerundeten Zeilen der 1. Ebene, damit sie zur Anzeige passt
  const alle = leer();
  for (const z of ersteZeilen) addiere(alle, z);
  const oh = gerundet(ohneKg);
  addiere(alle, oh);
  const summe = gerundet(alle);
  const kbGesamt = kbStand ? rund2(kbSumme) : null;
  return {
    zeilen,
    ohneKg: oh,
    summe: {
      ...summe,
      kb: kbGesamt,
      fortgeschrieben: rund2(fortSumme),
      // Positionen ohne Kostengruppe können zu einer fortgeschriebenen Gruppe gehören und dann doppelt zählen
      unsicher: oh.positionen > 0 && fortSumme > 0,
      abweichung: kbGesamt === null ? null : rund2(summe.prognose - kbGesamt),
    },
    nichtVergeben,
  };
}
