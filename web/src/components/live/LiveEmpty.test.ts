import { mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { expect, test } from 'vitest';
import { useCockpitStore } from '../../stores/cockpit';
import { useInboxStore } from '../../stores/inbox';
import type { CockpitState, Queued } from '../../types';
import { makeInbox, makeQueued } from '../inbox/fixtures';
import LiveEmpty from './LiveEmpty.vue';

function mountEmpty(queued: Queued[], state: Partial<CockpitState> = {}) {
  const pinia = createPinia();
  setActivePinia(pinia);
  useCockpitStore().receive({ repo: 'acme/score-pad', phase: 'running', warnings: [], poll: null, nextCheckAt: null, runs: [], ...state });
  useInboxStore().inbox = makeInbox({ queued });
  return mount(LiveEmpty, { global: { plugins: [pinia] } });
}

test('counts only the queued issues that wait for no other issue as waiting for the next poll', () => {
  const empty = mountEmpty([makeQueued(1), makeQueued(2, { waitsFor: ['#1'] })]);
  expect(empty.text()).toContain('Nothing running.');
  expect(empty.text()).toContain('1 issue waits for the next poll.');
});

test('when every queued issue waits for other issues, says so, not the next poll', () => {
  const empty = mountEmpty([makeQueued(2, { waitsFor: ['#1'] }), makeQueued(3, { waitsFor: ['#7'] })]);
  expect(empty.text()).toContain('2 issues wait for other issues.');
  expect(empty.text()).not.toContain('next poll');
});

test('while the factory waits for the usage limit, the queue waits for it too', () => {
  const empty = mountEmpty([makeQueued(1)], { poll: '0 eligible · usage limit until 14:30 · next poll 14:05' });
  expect(empty.text()).toContain('1 issue waits for the usage limit until 14:30.');
  expect(empty.text()).not.toContain('next poll');
});

test('while the factory stops, it says the queue does not start', () => {
  const empty = mountEmpty([makeQueued(1), makeQueued(2)], { phase: 'stopping' });
  expect(empty.text()).toContain('2 issues wait; the factory stops and starts none.');
  expect(empty.text()).not.toContain('next poll');
});
