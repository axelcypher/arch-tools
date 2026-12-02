import { describe, expect, it } from 'vitest';
import type { Formattext } from './rtf';
import { ERGAENZUNG_BIETER, STANDARD_KOPF, gleicherText, rtfLesen, rtfSchreiben } from './rtf';

/** Langtext im Aufbau wie AVAPLAN (WPTools) – frei erfunden, nur die Steuerwörter entsprechen dem Original */
const MUSTER =
  STANDARD_KOPF +
  "{\\*\\listtable{\\list\\listtemplateid1{\\listlevel\\levelnfc0{\\leveltext\\'02\\'00.;}{\\levelnumbers\\'01;}}\\listid1}}" +
  '{\\*\\listoverridetable{\\listoverride\\listid1\\listoverridecount0\\ls1}}' +
  '{\\wpparid0\\plain\\fs20 Normal \\cf1 rot\\cf0  wieder normal\\par\n' +
  '\\li720\\wpparid0\\plain\\fs20 Eingerückt\\par\n' +
  '\\ls1\\ilvl2{\\listtext\\fs20 1.\\tab}\\pnstart1\\li360\\fi-360\\wpparid0\\plain\\fs20 Erstens\\par\n' +
  '{\\listtext\\fs20 2.\\tab}\\wpparid0\\plain\\fs20 Zweitens\\par\n' +
  '\\pard\\plain\\wpparid0\\plain\\fs20\\par\n' +
  '\\wpparid0\\plain\\fs20 Danach ohne Einzug\\par\n' +
  "\\wpparid0\\plain\\fs20{\\*\\bkmkstart APTSE=2_TE=B_NR=7}Fabrikat:\\line '\\par\n" +
  "\\wpparid0\\plain\\fs20 .....'{\\*\\bkmkend APTSE=2_TE=B_NR=7}\\li0\\fi0\\par\n" +
  '}}';

describe('RTF wie AVAPLAN: Farbe, Einzug, Listen, Textergänzungen', () => {
  const f = rtfLesen(MUSTER);

  it('liest Schriftfarbe als Index der Farbtabelle, Einzug in Twips und nummerierte Listen (Listentabelle zählt nicht als Liste)', () => {
    expect(f[0].laeufe).toEqual([{ text: 'Normal ' }, { text: 'rot', farbe: 1 }, { text: ' wieder normal' }]);
    expect(f[1]).toEqual({ laeufe: [{ text: 'Eingerückt' }], einzug: 720 });
    expect(f[2]).toEqual({ laeufe: [{ text: 'Erstens' }], liste: 'nummer' });
    expect(f[3]).toEqual({ laeufe: [{ text: 'Zweitens' }], liste: 'nummer' });
    // \pard setzt Einzug und Liste zurück
    expect(f[5]).toEqual({ laeufe: [{ text: 'Danach ohne Einzug' }] });
  });

  it('liest eine Textergänzung über zwei Absätze als zusammenhängende Läufe (Kennung = Name des Lesezeichens)', () => {
    expect(f[6].laeufe).toEqual([{ text: "Fabrikat:\n'", ergaenzung: 'APTSE=2_TE=B_NR=7' }]);
    expect(f[7].laeufe).toEqual([{ text: ".....'", ergaenzung: 'APTSE=2_TE=B_NR=7' }]);
    expect(f[7].einzug).toBeUndefined();
  });

  it('schreibt verlustfrei zurück: gleiche Absätze und Auszeichnungen nach erneutem Lesen', () => {
    const neu = rtfSchreiben(f, MUSTER);
    expect(gleicherText(rtfLesen(neu), f)).toBe(true);
  });

  it('schreibt Listen wie AVAPLAN: Listentabelle hinter dem Kopf, \\ls1\\ilvl2 bzw. \\ls2\\ilvl0, \\pard nach der Liste', () => {
    const text: Formattext = [{ laeufe: [{ text: 'a' }], liste: 'nummer' }, { laeufe: [{ text: 'b' }], liste: 'nummer' }, { laeufe: [{ text: 'c' }], liste: 'punkt' }, { laeufe: [{ text: 'd' }] }];
    const rtf = rtfSchreiben(text);
    expect(rtf).toContain('{\\*\\listtable');
    expect(rtf).toContain('{\\*\\listoverridetable');
    expect(rtf).toContain('\\ls1\\ilvl2{\\listtext\\fs20 1.\\tab}\\pnstart1\\li360\\fi-360\\wpparid0\\plain\\fs20 a\\par');
    expect(rtf).toContain('{\\listtext\\fs20 2.\\tab}\\wpparid0\\plain\\fs20 b\\par');
    expect(rtf).toContain("\\pard\\ls2\\ilvl0{\\listtext\\f1\\fs20 \\'B7\\tab}");
    expect(rtf).toContain('\\pard\\wpparid0\\plain\\fs20 d\\par');
    expect(rtfLesen(rtf)).toEqual(text);
  });

  it('ohne Listen keine Listentabelle; Einzug als \\li, danach \\pard', () => {
    const rtf = rtfSchreiben([{ laeufe: [{ text: 'x' }], einzug: 1440 }, { laeufe: [{ text: 'y' }] }]);
    expect(rtf).not.toContain('listtable');
    expect(rtf).toContain('\\li1440\\wpparid0\\plain\\fs20 x\\par');
    expect(rtf).toContain('\\pard\\wpparid0\\plain\\fs20 y\\par');
  });

  it('nummeriert Textergänzungen fortlaufend neu – auch kopierte mit gleichem Namen werden zwei Lesezeichen', () => {
    const te = (text: string) => ({ text, ergaenzung: `${ERGAENZUNG_BIETER}_NR=1` });
    const rtf = rtfSchreiben([{ laeufe: [te("Hersteller: '...'")] }, { laeufe: [] }, { laeufe: [{ text: 'davor ' }, te("Typ: '...'"), { text: ' danach', fett: true }] }]);
    expect(rtf).toContain("{\\*\\bkmkstart APTSE=2_TE=B_NR=1}Hersteller: '...'{\\*\\bkmkend APTSE=2_TE=B_NR=1}");
    expect(rtf).toContain("davor {\\*\\bkmkstart APTSE=2_TE=B_NR=2}Typ: '...'{\\*\\bkmkend APTSE=2_TE=B_NR=2}{\\b  danach}");
  });

  it('Farbe zusammen mit fett in einer Gruppe', () => {
    const rtf = rtfSchreiben([{ laeufe: [{ text: 'Achtung', fett: true, farbe: 1 }] }]);
    expect(rtf).toContain('{\\b\\cf1 Achtung}');
    expect(rtfLesen(rtf)[0].laeufe).toEqual([{ text: 'Achtung', fett: true, farbe: 1 }]);
  });

  it('zwei angrenzende Ergänzungen bleiben getrennt – in Folgeabsätzen und direkt nebeneinander im selben Absatz', () => {
    const rtf =
      STANDARD_KOPF +
      "{\\wpparid0\\plain\\fs20 {\\*\\bkmkstart APTSE=2_TE=B_NR=1}Hersteller: '...'{\\*\\bkmkend APTSE=2_TE=B_NR=1}\\par\n" +
      "\\wpparid0\\plain\\fs20 {\\*\\bkmkstart APTSE=2_TE=B_NR=2}Typ: '...'{\\*\\bkmkend APTSE=2_TE=B_NR=2}{\\*\\bkmkstart APTSE=2_TE=B_NR=3}Farbe: '...'{\\*\\bkmkend APTSE=2_TE=B_NR=3}\\par\n}}";
    const neu = rtfSchreiben(rtfLesen(rtf), rtf);
    expect(neu.match(/bkmkstart [^}]*/g)).toEqual(['bkmkstart APTSE=2_TE=B_NR=1', 'bkmkstart APTSE=2_TE=B_NR=2', 'bkmkstart APTSE=2_TE=B_NR=3']);
    expect(neu).toContain('{\\*\\bkmkend APTSE=2_TE=B_NR=1}\\par');
    expect(neu).toContain("Typ: '...'{\\*\\bkmkend APTSE=2_TE=B_NR=2}{\\*\\bkmkstart APTSE=2_TE=B_NR=3}Farbe");
  });

  it('leere Ergänzung und Ergänzung über einen leeren Absatz bleiben erhalten', () => {
    const rtf =
      STANDARD_KOPF +
      '{\\wpparid0\\plain\\fs20 A{\\*\\bkmkstart APTSE=2_TE=B_NR=1}{\\*\\bkmkend APTSE=2_TE=B_NR=1}B\\par\n' +
      "\\wpparid0\\plain\\fs20 {\\*\\bkmkstart APTSE=2_TE=B_NR=2}Hersteller:\\par\n\\pard\\plain\\wpparid0\\plain\\fs20\\par\n\\wpparid0\\plain\\fs20 '...'{\\*\\bkmkend APTSE=2_TE=B_NR=2}\\par\n}}";
    const f = rtfLesen(rtf);
    expect(f[0].laeufe).toEqual([{ text: 'A' }, { text: '', ergaenzung: 'APTSE=2_TE=B_NR=1' }, { text: 'B' }]);
    expect(f[2]).toEqual({ laeufe: [], ergaenzung: 'APTSE=2_TE=B_NR=2' });
    const neu = rtfSchreiben(f, rtf);
    expect(neu).toContain('A{\\*\\bkmkstart APTSE=2_TE=B_NR=1}{\\*\\bkmkend APTSE=2_TE=B_NR=1}B');
    expect(neu.match(/bkmkstart [^}]*/g)).toEqual(['bkmkstart APTSE=2_TE=B_NR=1', 'bkmkstart APTSE=2_TE=B_NR=2']);
    expect(gleicherText(rtfLesen(neu), f)).toBe(true);
  });

  it('fremde Farbtabelle: Lesen rechnet auf die Standardtabelle um, Schreiben setzt sie ein – die gewählte Farbe bleibt', () => {
    const kopf = STANDARD_KOPF.replace(/\{\\colortbl[^}]*\}/, '{\\colortbl\\red0\\green0\\blue0;\\red0\\green0\\blue255;\\red1\\green2\\blue3;}');
    const vorher = kopf + '{\\plain\\fs20 {\\cf1 blau} {\\cf2 fremd}\\par\n}}';
    // Index 1 der fremden Tabelle ist Blau – in der Standardtabelle Index 3; eine dort fehlende Farbe wird automatisch
    expect(rtfLesen(vorher)[0].laeufe).toEqual([{ text: 'blau', farbe: 3 }, { text: ' fremd' }]);
    const neu = rtfSchreiben([{ laeufe: [{ text: 'rot', farbe: 1 }] }], vorher);
    expect(neu).toContain(/\{\\colortbl[^}]*\}/.exec(STANDARD_KOPF)![0]);
    expect(neu).toContain('{\\cf1 rot}');
    expect(rtfLesen(neu)[0].laeufe).toEqual([{ text: 'rot', farbe: 1 }]);
  });

  it('Kopf ohne Farbtabelle: die Standardtabelle wird hinter den Schriften eingesetzt', () => {
    const vorher = STANDARD_KOPF.replace(/\{\\colortbl[^}]*\}/, '') + '{\\plain\\fs20 x\\par\n}}';
    const neu = rtfSchreiben([{ laeufe: [{ text: 'rot', farbe: 1 }] }], vorher);
    expect(neu).toContain('Wingdings;}}{\\colortbl');
    expect(rtfLesen(neu)[0].laeufe).toEqual([{ text: 'rot', farbe: 1 }]);
  });

  it('eine leere Ergänzung im letzten Absatz wird nicht als leerer Schlussabsatz abgeschnitten', () => {
    const rtf = STANDARD_KOPF + '{\\plain\\fs20 Text\\par\n\\plain\\fs20 {\\*\\bkmkstart APTSE=2_TE=B_NR=1}{\\*\\bkmkend APTSE=2_TE=B_NR=1}\\par\n}}';
    const f = rtfLesen(rtf);
    expect(f).toEqual([{ laeufe: [{ text: 'Text' }] }, { laeufe: [{ text: '', ergaenzung: 'APTSE=2_TE=B_NR=1' }] }]);
    expect(rtfSchreiben(f, rtf)).toContain('{\\*\\bkmkstart APTSE=2_TE=B_NR=1}{\\*\\bkmkend APTSE=2_TE=B_NR=1}');
  });

  it('ohne Symbolschrift im Kopf steht der Listenpunkt in der Grundschrift', () => {
    const vorher = STANDARD_KOPF.replace('{\\f1\\fnil\\fcharset2 Symbol;}', '') + '{\\plain\\fs20 x\\par\n}}';
    expect(rtfSchreiben([{ laeufe: [{ text: 'a' }], liste: 'punkt' }], vorher)).toContain("{\\listtext\\fs20 \\'B7\\tab}");
  });

  it('Lesezeichen ohne Textergänzung (andere Programme) bleiben ohne Kennzeichen', () => {
    const rtf = STANDARD_KOPF + '{\\plain\\fs20 {\\*\\bkmkstart Marke}Text{\\*\\bkmkend Marke}\\par\n}}';
    expect(rtfLesen(rtf)[0].laeufe).toEqual([{ text: 'Text' }]);
  });
});
