import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { makeInbox, makeReady, makeStopped } from '../components/inbox/fixtures';
import InboxCard from '../components/inbox/InboxCard.vue';
import { makeRun, NOW } from '../components/live/fixtures';
import RunCard from '../components/live/RunCard.vue';
import { useCockpitStore } from '../stores/cockpit';
import { useInboxStore } from '../stores/inbox';
import type { Run } from '../types';
import LiveWide from './LiveWide.vue';
import { createMemoryHistory } from 'vue-router';
import { createAppRouter } from '../router';

function mountWide(runs: Run[]) {
  const pinia = createPinia();
  setActivePinia(pinia);
  useCockpitStore().receive({ repo: 'acme/score-pad', phase: 'running', warnings: [], poll: null, runs });
  return mount(LiveWide, { global: { plugins: [pinia, createAppRouter(createMemoryHistory())] } });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => vi.useRealTimers());

test('three running runs show as three cards, oldest first', () => {
  const wide = mountWide([
    makeRun({ issue: 3, startedAt: NOW - 1000 }),
    makeRun({ issue: 1, startedAt: NOW - 9000 }),
    makeRun({ issue: 9, status: 'done', endedAt: NOW, end: 'merged' }),
    makeRun({ issue: 2, startedAt: NOW - 5000 }),
  ]);
  const cards = wide.findAllComponents(RunCard);
  expect(cards).toHaveLength(3);
  expect(cards.map((c) => c.props('run').issue)).toEqual([1, 2, 3]);
  expect(wide.find('.runs').exists()).toBe(true);
  expect(wide.find('.sec-h').text()).toBe('Running3 running');
});

test('nothing running says Nothing to do.', () => {
  const wide = mountWide([]);
  expect(wide.findAllComponents(RunCard)).toHaveLength(0);
  expect(wide.text()).toContain('Nothing to do.');
});

test('Waits for you shows every inbox item as a compact card, with the count', async () => {
  const wide = mountWide([]);
  useInboxStore().inbox = makeInbox({ stopped: [makeStopped({ number: 1 })], ready: [makeReady(5)] });
  await wide.vm.$nextTick();
  const waits = wide.find('[aria-label="Waits for you"]');
  expect(waits.find('.sec-h').text()).toBe('Waits for you2');
  const cards = wide.findAllComponents(InboxCard);
  expect(cards.map((c) => [c.props('entry').item.number, c.props('compact')])).toEqual([[1, true], [5, true]]);
});

test('Waits for you with nothing in the inbox says nothing waits', () => {
  const wide = mountWide([]);
  expect(wide.find('[aria-label="Waits for you"]').text()).toContain('Nothing waits for you.');
});
