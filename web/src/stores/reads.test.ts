import { flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, expect, test, vi } from 'vitest';
import { makeRun } from '../components/live/fixtures';
import type { CockpitState, Run } from '../types';
import { useCockpitStore } from './cockpit';
import { useReadsStore } from './reads';

const state = (runs: Run[]): CockpitState => ({ repo: 'acme/web', phase: 'running', warnings: [], poll: null, nextCheckAt: null, runs });
const good = (answer: string) => vi.fn((fresh: boolean) => Promise.resolve({ ok: true as const, answer: fresh ? `${answer} fresh` : answer }));

beforeEach(() => setActivePinia(createPinia()));

test('a run that ends makes the history on screen read again', async () => {
  const reads = useReadsStore();
  const live = useCockpitStore();
  const list = good('list');
  reads.watch('/api/history', list);
  await reads.read('/api/history', list);
  live.receive(state([makeRun({ issue: 5 })]));
  await flushPromises();
  expect(list).toHaveBeenCalledTimes(1);
  live.receive(state([makeRun({ issue: 5, status: 'done' })]));
  await flushPromises();
  expect(list).toHaveBeenCalledTimes(2);
});

test("a run that ends marks the list and its issue's history out of date, not other issues", async () => {
  const reads = useReadsStore();
  const live = useCockpitStore();
  for (const key of ['/api/history', '/api/history/5', '/api/history/6']) await reads.read(key, good(key));
  live.receive(state([makeRun({ issue: 5 }), makeRun({ issue: 6 })]));
  await flushPromises();
  live.receive(state([makeRun({ issue: 6 })]));
  await flushPromises();
  expect(reads.entries['/api/history'].stale).toBe(true);
  expect(reads.entries['/api/history/5'].stale).toBe(true);
  expect(reads.entries['/api/history/6'].stale).toBe(false);
  expect(reads.entries['/api/history/5'].data).toBe('/api/history/5');
});

test('data not on screen is not read again when a run ends', async () => {
  const reads = useReadsStore();
  const live = useCockpitStore();
  const list = good('list');
  reads.watch('/api/history', list);
  await reads.read('/api/history', list);
  reads.unwatch('/api/history');
  live.receive(state([makeRun({ issue: 5 })]));
  live.receive(state([makeRun({ issue: 5, status: 'failed' })]));
  await flushPromises();
  expect(list).toHaveBeenCalledTimes(1);
});

test('a read clears the out-of-date mark', async () => {
  const reads = useReadsStore();
  reads.invalidate(['/api/history']);
  await reads.read('/api/history', good('list'));
  expect(reads.entries['/api/history'].stale).toBe(false);
});

test('after a run ends, the history on screen is read again with fresh', async () => {
  const reads = useReadsStore();
  const live = useCockpitStore();
  const list = good('list');
  reads.watch('/api/history', list);
  await reads.read('/api/history', list);
  live.receive(state([makeRun({ issue: 5 })]));
  live.receive(state([makeRun({ issue: 5, status: 'done' })]));
  await flushPromises();
  expect(list).toHaveBeenLastCalledWith(true);
});

test('after a run ends while the history is not shown, the next read of it asks for fresh', async () => {
  const reads = useReadsStore();
  const live = useCockpitStore();
  const list = good('list');
  await reads.read('/api/history', list);
  live.receive(state([makeRun({ issue: 5 })]));
  live.receive(state([makeRun({ issue: 5, status: 'done' })]));
  await reads.read('/api/history', list);
  expect(list).toHaveBeenLastCalledWith(true);
});

test('a read of a key that is not out of date does not ask for fresh', async () => {
  const reads = useReadsStore();
  const list = good('list');
  await reads.read('/api/history', list);
  await reads.read('/api/history', list);
  expect(list.mock.calls).toEqual([[false], [false]]);
});

test('a read sent before a run ended does not clear the out-of-date mark', async () => {
  const reads = useReadsStore();
  const live = useCockpitStore();
  let answer: (told: { ok: true; answer: string }) => void = () => {};
  const slow = vi.fn(() => new Promise<{ ok: true; answer: string }>((resolve) => { answer = resolve; }));
  reads.watch('/api/history', slow);
  const pending = reads.read('/api/history', slow);
  reads.unwatch('/api/history');
  live.receive(state([makeRun({ issue: 5 })]));
  live.receive(state([makeRun({ issue: 5, status: 'done' })]));
  answer({ ok: true, answer: 'old list' });
  await pending;
  expect(reads.entries['/api/history'].stale).toBe(true);
  const list = good('list');
  await reads.read('/api/history', list);
  expect(list).toHaveBeenLastCalledWith(true);
});
