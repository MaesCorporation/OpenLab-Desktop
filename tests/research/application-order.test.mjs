// The judge of an application chooses its own values: they must follow the sheet, or a right application is said to be wrong.
import { cleanAppSheet } from '../../server/research/build/application/sheet.mjs';
import { expect, it } from 'vitest';
import { namesOf } from '../../server/research/build/application/forms.mjs';
import { inOrder } from '../../server/research/build/application/proof.mjs';

const order = (first, next) => ({ table: 'prets', form: { kind: 'order', first, next, same: false } });

it('fills the dates of a line in the order the sheet asks for, and leaves what an example imposes', () => {
  const body = { demande: '2026-12-24', debut: '2026-12-24', fin: '2026-12-24' };
  inOrder(body, {}, [order('debut', 'fin'), order('demande', 'debut')], 'prets');
  expect(body.demande < body.debut && body.debut < body.fin).toBe(true);
  const wrong = { debut: '2026-12-24', fin: '2026-12-20' };
  inOrder(wrong, { fin: '2026-12-20' }, [order('debut', 'fin')], 'prets');
  expect(wrong.fin).toBe('2026-12-20');
});

it('reads “objets.id” on a loan as the object it is linked to, and nothing when two fields lead there', () => {
  const objets = { key: 'objets', one: 'objet', many: 'objets', fields: [{ key: 'nom', label: 'Nom', type: 'text' }] };
  const prets = (...keys) => ({ key: 'prets', one: 'prêt', many: 'prêts', fields: keys.map((key) => ({ key, label: key, type: 'link', to: 'objets' })) });
  const one = [objets, prets('objet')];
  expect(namesOf(one).find(one[1], 'objets.id').path).toBe('objet');
  expect(namesOf(one).find(one[1], 'objet.id').path).toBe('objet');
  const two = [objets, prets('pris', 'rendu')];
  expect(namesOf(two).find(two[1], 'objets.id')).toBe(null);
});

it('an action that names no table goes where its field is, or is set aside: the sheet never falls with it', () => {
  const read = (how) => cleanAppSheet({ tables: [{ name: 'tissus', one: 'tissu', fields: [{ label: 'Nom', type: 'text' }] }, { name: 'clients', one: 'client', fields: [{ label: 'Email', type: 'text' }] }], actions: [{ label: 'Bouton', kind: 'other', how }] }, 'q', 0, null, { proposed: true });
  expect(read('vider email').actions).toMatchObject([{ table: 'clients' }]);
  expect(read('faire un geste utile')).toMatchObject({ actions: [], refused: [{ kind: 'actions', label: 'Bouton' }] });
});
