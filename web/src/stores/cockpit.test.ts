import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { CockpitState, Run } from '../types';
import { endTime, useCockpitStore } from './cockpit';

function run(issue: number, status: Run['status']): Run {
  return {
    issue, stage: 'implement', title: `Issue ${issue}`, status, startedAt: 1000, session: null, step: null, lastStepAt: null,
    endedAt: null, end: null, costUsd: 0, tokensIn: 0, cachedIn: 0, tokensOut: 0, denials: 0, sessions: 0, steps: [], activity: [],
  };
}

function state(runs: Run[]): CockpitState {
  return { repo: 'acme/score-pad', phase: 'running', warnings: [], poll: null, nextCheckAt: null, runs };
}

beforeEach(() => {
  setActivePinia(createPinia());
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test('the store starts connecting with no state', () => {
  const store = useCockpitStore();
  expect(store.connection).toBe('connecting');
  expect(store.state).toBeNull();
  expect(store.frozenAt).toBeNull();
});

test('lost() twice keeps the first frozenAt', () => {
  const store = useCockpitStore();
  vi.setSystemTime(5000);
  store.lost();
  vi.setSystemTime(9000);
  store.lost();
  expect(store.connection).toBe('offline');
  expect(store.frozenAt).toBe(5000);
});

test('receive after lost is live again with frozenAt null', () => {
  const store = useCockpitStore();
  store.lost();
  store.receive(state([]));
  expect(store.connection).toBe('live');
  expect(store.frozenAt).toBeNull();
  expect(store.state?.repo).toBe('acme/score-pad');
});

test('lost keeps the last state', () => {
  const store = useCockpitStore();
  store.receive(state([run(1, 'running')]));
  store.lost();
  expect(store.state?.runs).toHaveLength(1);
});

test('loggedOut() marks the login as gone', () => {
  const store = useCockpitStore();
  store.lost();
  store.loggedOut();
  expect(store.connection).toBe('loggedOut');
});

test('running and ended split the runs', () => {
  const store = useCockpitStore();
  expect(store.running).toEqual([]);
  expect(store.ended).toEqual([]);
  store.receive(state([run(1, 'running'), run(2, 'done'), run(3, 'parked'), run(4, 'running'), run(5, 'failed')]));
  expect(store.running.map((r) => r.issue)).toEqual([1, 4]);
  expect(store.ended.map((r) => r.issue)).toEqual([2, 3, 5]);
});

test('runningOldestFirst lists the running runs by start, oldest first', () => {
  const store = useCockpitStore();
  expect(store.runningOldestFirst).toEqual([]);
  const at = (r: Run, startedAt: number): Run => ({ ...r, startedAt });
  store.receive(state([at(run(1, 'running'), 300), at(run(2, 'done'), 50), at(run(3, 'running'), 100), at(run(4, 'running'), 200)]));
  expect(store.runningOldestFirst.map((r) => r.issue)).toEqual([3, 4, 1]);
});

test('endedNewestFirst lists the ended runs by end, newest first, a run with no end by its start', () => {
  const store = useCockpitStore();
  expect(store.endedNewestFirst).toEqual([]);
  const ended = (r: Run, endedAt: number | null, startedAt = 0) => ({ ...r, endedAt, startedAt });
  store.receive(state([
    ended(run(1, 'done'), 100), ended(run(2, 'running'), null, 900), ended(run(3, 'failed'), 300),
    ended(run(4, 'parked'), null, 200), ended(run(5, 'done'), 50),
  ]));
  expect(store.endedNewestFirst.map((r) => r.issue)).toEqual([3, 4, 1, 5]);
});

test('endTime is when a run ended, or its start when it has no end', () => {
  expect(endTime({ ...run(1, 'done'), startedAt: 100, endedAt: 400 })).toBe(400);
  expect(endTime({ ...run(2, 'parked'), startedAt: 100, endedAt: null })).toBe(100);
});

test('halted is true while the factory stops and once it has stopped', () => {
  const store = useCockpitStore();
  expect(store.halted).toBe(false);
  for (const [phase, halted] of [['running', false], ['stopping', true], ['stopped', true]] as const) {
    store.receive({ ...state([]), phase });
    expect(store.halted).toBe(halted);
  }
});

test('lost() once the factory stops or has stopped ends the connection', () => {
  for (const phase of ['stopping', 'stopped'] as const) {
    setActivePinia(createPinia());
    const store = useCockpitStore();
    store.receive({ ...state([]), phase });
    store.lost();
    expect(store.connection).toBe('ended');
  }
});

test('lost() while the factory runs is offline', () => {
  const store = useCockpitStore();
  store.receive({ ...state([]), phase: 'running' });
  store.lost();
  expect(store.connection).toBe('offline');
});
