// The judge of an application chooses its own values: they must follow the sheet, or a right application is said to be wrong.
import { expect, it } from 'vitest';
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
