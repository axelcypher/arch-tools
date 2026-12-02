import { describe, expect, it } from 'vitest';
import type { Hinweis, Lv, Position } from './modell';
import { leeresLv } from './modell';
import type { Vorlagetext } from './textbibliothek';
import {
  gleicheVorlage,
  gruppeUmbenennen,
  gruppeVorschlag,
  gruppeVorwahl,
  neueVorlage,
  vorlageAendern,
  vorlageAusHinweis,
  vorlageDuplizieren,
  vorlageErsetzen,
  vorlagenArt,
  vorlagenAusLv,
  vorlagenEntfernen,
  vorlagenGruppen,
  vorlagenSortiert,
  vorlagenSuchen,
  vorlagenVerschieben,
} from './textbibliothek';

const text = (t: string) => [{ laeufe: [{ text: t }] }];
const hinweis = (id: string, kurztext: string, langtext: string, vorbemerkung = false): Hinweis => ({
  id,
  art: 'hinweis',
  kurztext,
  langtext: text(langtext),
  ...(vorbemerkung ? { vorbemerkung: true } : {}),
});
const position = (id: string, kurztext: string): Position => ({ id, art: 'position', oz: '0010', kurztext, langtext: [], einheit: 'm²', menge: 1, positionsart: 'normal', preise: {} });

const lvMit = (): Lv => ({
  ...leeresLv('G08 Rohbau'),
  elemente: [
    hinweis('v', 'Allgemeine Vorbemerkungen', 'Die Baustelle ist sauber zu halten.', true),
    {
      id: 'a',
      art: 'abschnitt',
      oz: '01',
      kurztext: 'Mauerwerk',
      langtext: [],
      kinder: [hinweis('h', 'Hinweis Statik', 'Vor Ausführung Statik beachten.'), position('p', 'Innenwand KS 17,5 cm'), hinweis('leer', 'Hinweis', '')],
    },
  ],
});

describe('Vorlagen aus Vorbemerkungen und Hinweisen', () => {
  it('vorlageAusHinweis: Art nach dem Element, Überschrift und Text', () => {
    const v = vorlageAusHinweis(hinweis('v', 'Vorbemerkung Gerüst', 'Gerüst stellt der AN.', true), 'Rohbau');
    expect(v).toMatchObject({ art: 'vorbemerkung', gruppe: 'Rohbau', kurztext: 'Vorbemerkung Gerüst', langtext: text('Gerüst stellt der AN.') });
    expect(vorlageAusHinweis(hinweis('h', 'Hinweis', 'x'), 'R').art).toBe('hinweis');
  });

  it('ältere Einträge ohne Art sind Positionen', () => {
    expect(vorlagenArt({})).toBe('position');
  });

  it('„Aus diesem LV übernehmen“ nimmt Positionen, Vorbemerkungen und Hinweise mit Text auf, gleiche nur einmal', () => {
    const neu = vorlagenAusLv(lvMit(), 'Rohbau', []);
    expect(neu.map((v) => [vorlagenArt(v), v.kurztext])).toEqual([
      ['vorbemerkung', 'Allgemeine Vorbemerkungen'],
      ['hinweis', 'Hinweis Statik'],
      ['position', 'Innenwand KS 17,5 cm'],
    ]);
    expect(vorlagenAusLv(lvMit(), 'Rohbau', neu)).toEqual([]);
  });

  it('Suche lässt sich auf Arten beschränken', () => {
    const liste: Vorlagetext[] = vorlagenAusLv(lvMit(), 'Rohbau', []);
    expect(vorlagenSuchen(liste, '', undefined, ['position']).map((v) => v.kurztext)).toEqual(['Innenwand KS 17,5 cm']);
    expect(vorlagenSuchen(liste, 'statik', undefined, ['vorbemerkung', 'hinweis']).map((v) => v.kurztext)).toEqual(['Hinweis Statik']);
    expect(vorlagenSuchen(liste, '')).toHaveLength(3);
  });
});

describe('Gruppen frei benennen', () => {
  const v = (id: string, gruppe: string): Vorlagetext => ({ id, gruppe, kurztext: id, langtext: [], geaendert: '' });
  it('gruppeUmbenennen benennt alle Vorlagen der Gruppe um (und führt mit einer gleichnamigen zusammen); leer ändert nichts', () => {
    const liste = [v('a', 'Rohbau'), v('b', 'Rohbau'), v('c', 'Maler')];
    expect(gruppeUmbenennen(liste, 'Rohbau', ' Mauerarbeiten ').map((x) => x.gruppe)).toEqual(['Mauerarbeiten', 'Mauerarbeiten', 'Maler']);
    expect(gruppeUmbenennen(liste, 'Rohbau', 'Maler').map((x) => x.gruppe)).toEqual(['Maler', 'Maler', 'Maler']);
    expect(gruppeUmbenennen(liste, 'Rohbau', '  ')).toBe(liste);
  });
  it('vorlagenVerschieben ändert nur die gewählten Vorlagen; leerer Name ändert nichts', () => {
    const liste = [v('a', 'Rohbau'), v('b', 'Rohbau'), v('c', 'Rohbau')];
    expect(vorlagenVerschieben(liste, ['b', 'c'], ' Dach ').map((x) => x.gruppe)).toEqual(['Rohbau', 'Dach', 'Dach']);
    expect(vorlagenVerschieben(liste, ['a'], ' ')).toBe(liste);
  });
  it('vorlagenSuchen: „“ filtert Vorlagen ohne Gruppe, undefined heißt alle Gruppen', () => {
    const liste = [v('a', ''), v('b', 'Maler')];
    expect(vorlagenSuchen(liste, '', '').map((x) => x.id)).toEqual(['a']);
    expect(vorlagenSuchen(liste, '').map((x) => x.id)).toEqual(['a', 'b']);
  });
  it('vorlagenGruppen: alphabetisch mit Anzahl, leere angelegte Gruppen mit 0', () => {
    const liste = [v('a', 'Rohbau'), v('b', 'Maler'), v('c', 'Rohbau')];
    expect(vorlagenGruppen(liste, ['Dach', 'Maler'])).toEqual([
      { name: 'Dach', anzahl: 0 },
      { name: 'Maler', anzahl: 1 },
      { name: 'Rohbau', anzahl: 2 },
    ]);
  });
  it('gruppeVorwahl: passende vorhandene Gruppe, sonst die zuletzt benutzte, sonst neu nach dem LV', () => {
    expect(gruppeVorwahl(['Maler', 'Rohbau'], 'rohbau', 'Maler')).toEqual({ gruppe: 'Rohbau', neu: false });
    expect(gruppeVorwahl(['Maler', 'Rohbau'], 'Dach', 'Maler')).toEqual({ gruppe: 'Maler', neu: false });
    expect(gruppeVorwahl(['Maler'], 'Dach', 'Weg')).toEqual({ gruppe: 'Dach', neu: true });
  });
  it('gruppeVorschlag: Bezeichnung des LV ohne Gewerknummer', () => {
    expect(gruppeVorschlag(leeresLv('G08 Rohbau'))).toBe('Rohbau');
    expect(gruppeVorschlag(leeresLv('G 12'))).toBe('Allgemein');
  });
});

describe('Vorlagen bearbeiten', () => {
  const pos = (id: string, kurztext: string, gruppe = 'Rohbau'): Vorlagetext => ({ id, gruppe, kurztext, langtext: [], einheit: 'm²', kostengruppe: '331', richtpreis: 12.5, geaendert: '' });

  it('vorlageAendern: Felder setzen, leere Angaben weglassen, leere Gruppe behält die alte', () => {
    const [x] = vorlageAendern([pos('a', 'Wand')], 'a', { kurztext: 'Innenwand', einheit: ' ', richtpreis: undefined, gruppe: '  ' });
    expect(x).toMatchObject({ kurztext: 'Innenwand', gruppe: 'Rohbau', kostengruppe: '331' });
    expect(x.einheit).toBeUndefined();
    expect(x.richtpreis).toBeUndefined();
    expect(x.geaendert).not.toBe('');
  });

  it('vorlageAendern: Art wechseln – Hinweise haben keine Einheit, Kostengruppe, Richtpreis; Position heißt ohne Art', () => {
    const [h] = vorlageAendern([pos('a', 'Wand')], 'a', { art: 'hinweis' });
    expect(h.art).toBe('hinweis');
    expect([h.einheit, h.kostengruppe, h.richtpreis]).toEqual([undefined, undefined, undefined]);
    const [p] = vorlageAendern([h], 'a', { art: 'position' });
    expect('art' in p).toBe(false);
    expect(vorlagenArt(p)).toBe('position');
  });

  it('neueVorlage: leer in der Gruppe, Position ohne Art', () => {
    expect(neueVorlage('position', 'Dach')).toMatchObject({ gruppe: 'Dach', kurztext: '', langtext: [] });
    expect('art' in neueVorlage('position', 'Dach')).toBe(false);
    expect(neueVorlage('vorbemerkung', 'Dach').art).toBe('vorbemerkung');
  });

  it('vorlageDuplizieren: Kopie mit neuer Kennung direkt hinter dem Original', () => {
    const { liste, kopie } = vorlageDuplizieren([pos('a', 'Wand'), pos('b', 'Decke')], 'a');
    expect(liste.map((x) => x.kurztext)).toEqual(['Wand', 'Wand (Kopie)', 'Decke']);
    expect(kopie!.id).not.toBe('a');
    expect(kopie).toMatchObject({ einheit: 'm²', kostengruppe: '331', richtpreis: 12.5 });
    expect(vorlageDuplizieren([pos('a', 'Wand')], 'x').kopie).toBeNull();
  });

  it('vorlagenEntfernen, vorlagenSortiert (Gruppe, dann Kurztext mit Zahlen)', () => {
    const liste = [pos('a', 'Wand 10', 'Rohbau'), pos('b', 'Wand 9', 'Rohbau'), pos('c', 'Anstrich', 'Maler')];
    expect(vorlagenSortiert(liste).map((x) => x.id)).toEqual(['c', 'b', 'a']);
    expect(vorlagenEntfernen(liste, ['a', 'c']).map((x) => x.id)).toEqual(['b']);
  });

  it('gleicheVorlage: gleiche Art und gleicher Kurztext (ohne Groß-/Kleinschreibung); vorlageErsetzen behält die Kennung', () => {
    const liste = [pos('a', 'Innenwand'), { ...pos('h', 'Innenwand'), art: 'hinweis' as const }];
    expect(gleicheVorlage(liste, { kurztext: ' innenwand ' })?.id).toBe('a');
    expect(gleicheVorlage(liste, { art: 'hinweis', kurztext: 'Innenwand' })?.id).toBe('h');
    expect(gleicheVorlage(liste, { art: 'vorbemerkung', kurztext: 'Innenwand' })).toBeUndefined();
    const neu = vorlageErsetzen(liste, 'a', { ...pos('z', 'Innenwand'), einheit: 'm' });
    expect(neu[0]).toMatchObject({ id: 'a', einheit: 'm' });
  });
});
