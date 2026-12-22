import { expect, test } from 'vitest';
import type { RunSteps } from '../types';
import type { ShownStep } from './rounds';
import { factoryText, needsLogs, sessionOf, stillToCome } from './opened';

const T = 1_000_000;
const done = (name: string, from: number, seconds: number, over: Partial<ShownStep> = {}): ShownStep =>
  ({ name, kind: 'agent', status: 'done', startedAt: T + from * 1000, seconds, ...over });
const factory = (name: string, from: number, seconds: number, over: Partial<ShownStep> = {}) => done(name, from, seconds, { kind: 'factory', ...over });
const usage = { turns: 3, durationMs: 219_000, costUsd: 0.79, tokensIn: 1000, cachedIn: 660, tokensOut: 100, models: [], denials: 0, reason: undefined };
const session = (name: string, from: number, output: Record<string, unknown> | null, over = {}): RunSteps['sessions'][number] =>
  ({ name, seq: 1, at: T + from * 1000 + 3, usage, confidence: null, limited: false, output, ...over });
const logs = (over: Partial<RunSteps>): RunSteps => ({ sessions: [], steps: [], ...over });
const logged = (step: string, from: number, over = {}): RunSteps['steps'][number] => ({ step, start: new Date(T + from * 1000 + 2).toISOString(), ms: 10, ok: true, ...over });

test('each of two reviews finds its own session, and a session of an earlier run is not taken for one', () => {
  const read = logs({ sessions: [session('review', 10, { verdict: 'findings' }), session('fix', 20, { status: 'complete' }), session('review', 30, { verdict: 'clean' })] });
  expect(sessionOf(read, done('review', 10, 10))?.decisions).toEqual([{ key: 'verdict', text: 'findings' }]);
  expect(sessionOf(read, done('review', 30, 10))?.decisions).toEqual([{ key: 'verdict', text: 'clean' }]);
  expect(sessionOf(read, done('review', 50, 10))).toBeNull();
});

test('a session has the words of the History page: its confidence, its usage line and its decisions', () => {
  const found = sessionOf(logs({ sessions: [session('gate', 0, { confidence: 88, missing: [] }, { confidence: 88 })] }), done('gate', 0, 60));
  expect(found).toMatchObject({ note: 'confidence 88', detail: '3 turns · 3m39s · 1.0k in (66% cached) · 100 out · ≈ $0.79', decisions: [{ key: 'missing', text: 'none' }], ended: true });
});

test('a session without a result says so by itself, with or without a usage line', () => {
  const read = logs({ sessions: [session('fix', 0, null), session('review', 5, null, { usage: null })] });
  expect(sessionOf(read, done('fix', 0, 5))).toMatchObject({ ended: false, decisions: [] });
  expect(sessionOf(read, done('review', 5, 5))).toMatchObject({ ended: false, detail: '' });
});

test('the logs are read for a finished session, and for a factory step whose activity line is gone and that they time', () => {
  const entry = { session: 'factory', text: 'checks', at: T };
  expect(needsLogs(done('review', 0, 5), null)).toBe(true);
  expect(needsLogs(factory('checks', 0, 5), null)).toBe(true);
  expect(needsLogs(factory('checks', 0, 5), entry)).toBe(false);
  expect(needsLogs(factory('push', 0, 5), null)).toBe(false);
  expect(needsLogs(done('review', 0, 0, { status: 'next', startedAt: null, seconds: null }), null)).toBe(false);
});

test('checks from the logs list every command: passed, failed and not run, the held-out ones as one', () => {
  const read = logs({ steps: [logged('checks', 0, { ok: false, commands: ['npm test', 'npm run lint', 'npm run e2e'], heldOut: 2, failed: 'npm run lint' })] });
  const { view } = factoryText(factory('checks and held-out checks', 0, 5, { status: 'failed' }), null, read);
  expect(view?.list.map((i) => [i.name, i.word, i.tone])).toEqual([
    ['npm test', '', 'done'], ['npm run lint', 'failed', 'fail'], ['npm run e2e', 'not run', 'none'], ['2 held-out checks', 'not run', 'none'],
  ]);
});

test('a failed held-out check from the logs fails their one entry; checks that passed have no failed one', () => {
  const of = (over: object) => factoryText(factory('checks', 0, 5), null, logs({ steps: [logged('checks', 0, { commands: ['npm test'], heldOut: 1, ...over })] })).view?.list.map((i) => [i.name, i.word]);
  expect(of({ ok: false, failed: 'held-out checks' })).toEqual([['npm test', ''], ['1 held-out check', 'failed']]);
  expect(of({ failed: null })).toEqual([['npm test', ''], ['1 held-out check', '']]);
});

test('tests on the base from the logs say how many files passed there', () => {
  const read = logs({ steps: [logged('testFiles', 0, { files: 5, passed: 2, timedOut: 0 })] });
  expect(factoryText(factory('tests on the base', 0, 5), null, read)).toMatchObject({ view: null, detail: '5 test files · 2 pass on the base' });
});

test('a factory step with its activity line shows what the activity shows, and any other its sentence', () => {
  const entry = { session: 'factory', text: 'checks', at: T, detail: { kind: 'checks' as const, items: [{ name: 'npm test', startedAt: T, endedAt: T + 5000, ok: false }], output: [], usualMs: null } };
  expect(factoryText(factory('checks', 0, 5), entry, null).view?.list).toEqual([{ name: 'npm test', word: 'failed', tone: 'fail', time: '5s' }]);
  expect(factoryText(factory('push', 0, 5), null, null)).toMatchObject({ view: null, sentence: expect.stringMatching(/^Pushes the checked commit/) });
  expect(factoryText(factory('setup', 0, 5), null, logs({}))).toMatchObject({ view: null, sentence: "Runs the target's setup commands.", detail: '' });
  expect(factoryText(factory('something new', 0, 5), null, null).sentence).toBe('something new');
});

test('a step still to come says what it will do: a session with the words of History, a factory step its sentence', () => {
  expect(stillToCome(done('review', 0, 0))).toBe("Reviewed the branch's diff against the base. Changes no file.");
  expect(stillToCome(factory('pull request', 0, 0))).toBe('Opens the pull request on GitHub.');
  expect(stillToCome(done('something new', 0, 0))).toBe('something new');
});
