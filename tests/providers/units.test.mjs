// The exact conversions given with a question that mixes units.
import { afterEach, describe, expect, it } from 'vitest';
import { unitFacts } from '../../server/ai/units.mjs';
import { setServerLang } from '../../server/i18n.mjs';
import { fakeModel, startWithModel } from '../proactive/helpers.mjs';

afterEach(() => setServerLang('fr'));

describe('the units of a question', () => {
  it('come with their conversion, exact, in the language of the user', () => {
    expect(unitFacts('un script qui calcule les litres pour 20 m² à 15 mm')).toBe(
      'Conversions exactes, à utiliser telles quelles : une hauteur de 1 mm sur 1 m² fait 1 litre : litres = m² × mm.'
    );
    expect(unitFacts('Convertis 90 km/h en m/s')).toContain('1 m/s = 3,6 km/h');
    expect(unitFacts('Combien de temps pour 5 Go à 100 Mbit/s ?')).toContain('1 octet = 8 bits');
    expect(unitFacts('Un four de 2000 W pendant 3 heures, combien de kWh ?')).toContain('kWh = watts × heures');
    expect(unitFacts('2 hectares de blé, 30 mm de pluie, en m3')).toMatch(/1 hectare fait 10 m³/);
    setServerLang('en');
    expect(unitFacts('How many litres for 20 m2 at 15 mm?')).toContain('litres = m² × mm');
  });
  it('nothing is said when there is nothing to convert', () => {
    for (const t of [
      'Bonjour',
      'Un appartement de 40 m²',
      'Une vis de 8 mm',
      'J’ai 3 km à faire',
      'mm et m² sans aucun nombre',
      'Il a 20 ans, elle a l’air fatiguée',
      '',
    ])
      expect(unitFacts(t), t).toBe('');
  });
  it('reach the model', async () => {
    const seen = [];
    const model = await fakeModel((b) => (seen.push(JSON.stringify(b.messages)), '300 litres.'));
    const srv = await startWithModel(model);
    await srv.api('POST', '/api/chat/send', { content: 'Combien de litres pour 20 m² à 15 mm ?', model: 'fake:m' });
    await srv.close();
    await model.close();
    expect(seen[0]).toContain('litres = m² × mm');
  });
});
