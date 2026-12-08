import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, type Pinia, setActivePinia } from 'pinia';
import { beforeEach, expect, test, vi } from 'vitest';
import { type Answer, call } from '../../api';
import { useCockpitStore } from '../../stores/cockpit';
import type { CockpitState } from '../../types';
import FactoryStop from './FactoryStop.vue';

vi.mock('../../api', () => ({ call: vi.fn() }));
const stop = vi.mocked(call as (route: 'POST /api/factory/stop', params: object) => Promise<Answer<'POST /api/factory/stop'>>);

let pinia: Pinia;

function state(over: Partial<CockpitState> = {}): CockpitState {
  return { repo: 'acme/score-pad', phase: 'running', warnings: [], poll: null, nextCheckAt: null, runs: [], ...over };
}

function mountStop(s: CockpitState = state()) {
  useCockpitStore().receive(s);
  return mount(FactoryStop, { global: { plugins: [pinia] } });
}

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  stop.mockReset();
});

test('a running factory offers Stop factory, which says on hover that running agents finish', () => {
  const button = mountStop().find('[data-stop-factory]');
  expect(button.text()).toBe('Stop factory');
  expect(button.attributes('title')).toBe('Start no new runs, let the running agents finish, then exit');
});

test('the first click shows the factory stopping and offers Kill all now', async () => {
  stop.mockResolvedValue({ ok: true, answer: { step: 'finish' } });
  const part = mountStop();
  await part.find('[data-stop-factory]').trigger('click');
  await flushPromises();
  expect(stop).toHaveBeenCalledTimes(1);
  expect(part.find('[data-stop-factory]').exists()).toBe(false);
  expect(part.text()).toContain('stopping');
  const kill = part.find('[data-kill-all]');
  expect(kill.text()).toBe('Kill all now');
  expect(kill.attributes('title')).toBe('Kill every agent now and exit: their commits resume on the next start');
});

test('after Ctrl-C in the terminal the page offers Kill all now, and its click is the second step', async () => {
  stop.mockResolvedValue({ ok: true, answer: { step: 'kill' } });
  const part = mountStop(state({ phase: 'stopping' }));
  expect(part.find('[data-stop-factory]').exists()).toBe(false);
  await part.find('[data-kill-all]').trigger('click');
  await flushPromises();
  expect(stop).toHaveBeenCalledTimes(1);
  expect(part.find('[data-kill-all]').exists()).toBe(false);
  expect(part.text()).toContain('killing');
});

test('once the connection is gone after a stop, the page shows the factory stopped', async () => {
  // Stop is clicked and the stream is lost before a stopping state arrives: the store is not halted, so it stays offline.
  stop.mockResolvedValue({ ok: true, answer: { step: 'finish' } });
  const part = mountStop();
  await part.find('[data-stop-factory]').trigger('click');
  await flushPromises();
  useCockpitStore().lost();
  expect(useCockpitStore().connection).toBe('offline');
  await flushPromises();
  expect(part.find('[data-kill-all]').exists()).toBe(false);
  expect(part.text()).toBe('factory stopped');
});

test('a lost connection without a stop is not shown as stopped', async () => {
  const part = mountStop();
  useCockpitStore().lost();
  await flushPromises();
  expect(part.text()).not.toContain('stopped');
});

test('a refused stop leaves the button and shows the error', async () => {
  stop.mockResolvedValue({ ok: false, status: 403, error: 'changes are only taken from the cockpit page itself' });
  const part = mountStop();
  await part.find('[data-stop-factory]').trigger('click');
  await flushPromises();
  expect(part.find('[data-stop-factory]').exists()).toBe(true);
  expect(part.find('[role=alert]').text()).toBe('changes are only taken from the cockpit page itself');
});
