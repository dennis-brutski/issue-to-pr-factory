import { expect, test } from 'vitest';
import { STEPS } from '../../../lib/steps.mjs';
import { sentenceOf, stepLabel } from './factoryStep';

test('every step the factory writes has a sentence, and only a step it knows', () => {
  for (const name of [...Object.keys(STEPS), STEPS.checks.withHeldOut]) expect(sentenceOf(name), name).toMatch(/^[A-Z].*\.$/);
  expect(sentenceOf('something new')).toBeNull();
});

test('checks with held-out ones are called checks', () => {
  expect([stepLabel('checks and held-out checks'), stepLabel('checks'), stepLabel('push')]).toEqual(['checks', 'checks', 'push']);
});
