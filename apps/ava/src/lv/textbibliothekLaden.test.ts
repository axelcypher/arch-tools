import { describe, expect, it, vi } from 'vitest';

vi.mock('@core/platform/konfig', () => ({
  konfigLesen: vi.fn(async () => [
    { kurztext: 'Alt ohne Art', langtext: [] },
    { kurztext: 'Unbekannte Art', art: 'quatsch' },
    { kurztext: 'Vorbemerkung', art: 'vorbemerkung' },
    { kurztext: 'Hinweis', art: 'hinweis' },
    { art: 'hinweis' },
  ]),
  konfigAendern: vi.fn(),
}));

describe('vorlagenLaden (gemeinsamer Ordner)', () => {
  it('fehlende oder unbekannte Art wird zur Position, Einträge ohne Kurztext entfallen', async () => {
    const { vorlagenLaden, vorlagenArt } = await import('./textbibliothek');
    const liste = await vorlagenLaden();
    expect(liste.map((v) => [v.kurztext, vorlagenArt(v)])).toEqual([
      ['Alt ohne Art', 'position'],
      ['Unbekannte Art', 'position'],
      ['Vorbemerkung', 'vorbemerkung'],
      ['Hinweis', 'hinweis'],
    ]);
  });
});
