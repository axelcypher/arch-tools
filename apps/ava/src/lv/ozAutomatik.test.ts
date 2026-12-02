import { describe, expect, it } from 'vitest';
import type { Abschnitt, Lv, LvElement, Position } from './modell';
import { leeresLv } from './modell';
import { mitOzNachfuehren } from './ozAutomatik';

const pos = (id: string, oz: string, preise: Position['preise'] = {}): Position => ({ id, art: 'position', oz, kurztext: id, langtext: [], einheit: 'm', menge: 1, positionsart: 'normal', preise });
const ab = (id: string, oz: string, kinder: LvElement[]): Abschnitt => ({ id, art: 'abschnitt', oz, kurztext: id, langtext: [], kinder });
const lvMit = (elemente: LvElement[]): Lv => ({ ...leeresLv(), elemente });
const ozs = (lv: Lv) => (lv.elemente[0] as Abschnitt).kinder.map((k) => (k as Position).oz);

describe('mitOzNachfuehren', () => {
  const vorher = lvMit([ab('A', '01', [pos('a', '0010'), pos('b', '0020')])]);
  const eingefuegt = lvMit([ab('A', '01', [pos('a', '0010'), pos('n', '0030'), pos('b', '0020')])]);

  it('fortlaufendes LV bleibt fortlaufend', () => {
    expect(ozs(mitOzNachfuehren(vorher, eingefuegt, true))).toEqual(['0010', '0020', '0030']);
  });
  it('ausgeschaltet: unverändert', () => {
    expect(mitOzNachfuehren(vorher, eingefuegt, false)).toBe(eingefuegt);
  });
  it('vorher schon anders nummeriert: Nummern bleiben', () => {
    const eigen = lvMit([ab('A', '01', [pos('a', '0100'), pos('b', '0200')])]);
    expect(mitOzNachfuehren(eigen, eingefuegt, true)).toBe(eingefuegt);
  });
  it('mit eingetragenen Bietern (LV verschickt): Nummern bleiben', () => {
    const verschickt = { ...vorher, bieter: [...vorher.bieter, { id: 1, name: 'Muster Bau GmbH' }] };
    expect(mitOzNachfuehren(verschickt, eingefuegt, true)).toBe(eingefuegt);
  });
  it('mit Angeboten: Nummern bleiben', () => {
    const mitAngebot = lvMit([ab('A', '01', [pos('a', '0010', { '1': { ep: 5 } }), pos('b', '0020')])]);
    expect(mitOzNachfuehren(mitAngebot, eingefuegt, true)).toBe(eingefuegt);
  });
});
