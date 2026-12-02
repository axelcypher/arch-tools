import { describe, expect, it } from 'vitest';
import type { Hinweis, Lv, Position } from './modell';
import { leeresLv } from './modell';
import type { Vorlagetext } from './textbibliothek';
import { gruppeSetzen, gruppeUmbenennen, gruppeVorschlag, vorlageAusHinweis, vorlagenArt, vorlagenAusLv, vorlagenSuchen } from './textbibliothek';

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
  it('gruppeSetzen ändert nur die eine Vorlage', () => {
    const liste = [v('a', 'Rohbau'), v('b', 'Rohbau')];
    expect(gruppeSetzen(liste, 'b', 'Dach').map((x) => x.gruppe)).toEqual(['Rohbau', 'Dach']);
  });
  it('gruppeVorschlag: Bezeichnung des LV ohne Gewerknummer', () => {
    expect(gruppeVorschlag(leeresLv('G08 Rohbau'))).toBe('Rohbau');
    expect(gruppeVorschlag(leeresLv('G 12'))).toBe('Allgemein');
  });
});
