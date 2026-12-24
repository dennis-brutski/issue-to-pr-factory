import { expect, test } from 'vitest';
import type { HistoryIssue, HistoryItem } from '../types';
import { AUTO_MERGE_RESULTS } from '../../../lib/log-lines.mjs';
import { STEPS } from '../../../lib/steps.mjs';
import { autoMergeShown, decisionsOf, filterRuns, outcomeText, OUTCOME_MARKS, lanesOf, outcomeShown, shownRun, timelineOf, totals, waitedMs } from './history';

type IssueRun = HistoryIssue['runs'][number];

const usage = { turns: 0, durationMs: 0, costUsd: 0, tokensIn: 0, cachedIn: 0, tokensOut: 0, models: [], denials: 0, reason: undefined };

function item(issue: number, over: Partial<HistoryItem> = {}): HistoryItem {
  return {
    issue, index: 1, title: `Issue ${issue}`, startedAt: 0, endedAt: 60_000, nextAt: null, stage: 'implement', limited: false,
    outcome: { kind: 'pull request', url: `https://github.com/acme/web/pull/${issue + 1}` }, usage, sessionCount: 1, stepCount: 1, ...over,
  };
}

const items = [
  item(409, { title: 'Show the history on the cockpit page' }),
  item(410, { title: 'Stats for the owner', stage: 'review', outcome: { kind: 'stopped', label: 'agent could not finish', stage: 'review', questions: [] } }),
  item(4091, { title: 'Something else', stage: 'explore', outcome: { kind: 'write-up' } }),
  item(12, { title: 'Fix the History link', stage: 'review', outcome: { kind: 'pushed' } }),
];
const all = { q: '', stage: 'all', outcome: 'all' };
const issues = (list: HistoryItem[]) => list.map((r) => r.issue);

test('the search finds #409 by its number, with or without #', () => {
  expect(issues(filterRuns(items, { ...all, q: '#409' }))).toEqual([409, 4091]);
  expect(issues(filterRuns(items, { ...all, q: ' 410 ' }))).toEqual([410]);
});

test('the search finds part of a title, in any case', () => {
  expect(issues(filterRuns(items, { ...all, q: 'HISTORY' }))).toEqual([409, 12]);
  expect(issues(filterRuns(items, { ...all, q: 'cockpit pa' }))).toEqual([409]);
});

test('a run without a title is found by its number only', () => {
  expect(issues(filterRuns([item(5, { title: null })], { ...all, q: 'null' }))).toEqual([]);
  expect(issues(filterRuns([item(5, { title: null })], { ...all, q: '5' }))).toEqual([5]);
});

test('the stage filter, the outcome filter and the search combine', () => {
  expect(issues(filterRuns(items, { ...all, stage: 'review' }))).toEqual([410, 12]);
  expect(issues(filterRuns(items, { ...all, outcome: 'pushed' }))).toEqual([12]);
  expect(issues(filterRuns(items, { ...all, stage: 'review', outcome: 'stopped' }))).toEqual([410]);
  expect(issues(filterRuns(items, { q: 'history', stage: 'review', outcome: 'all' }))).toEqual([12]);
  expect(issues(filterRuns(items, { q: 'history', stage: 'review', outcome: 'stopped' }))).toEqual([]);
});

test('the totals add up the cost and the machine time of the runs shown', () => {
  const list = [item(1, { usage: { ...usage, costUsd: 1.5 } }), item(2, { startedAt: 0, endedAt: 120_000, usage: { ...usage, costUsd: 0.25 } })];
  expect(totals(list)).toEqual({ costUsd: 1.75, seconds: 180 });
});

test('an outcome shows as the prototype draws it, a stop with its label as the note', () => {
  expect(outcomeShown({ kind: 'pull request', url: 'https://github.com/acme/web/pull/12' })).toEqual({ mark: '✔', label: 'pull request', tone: 'oc-done', note: '#12' });
  expect(outcomeShown({ kind: 'stopped', label: 'not clear enough', stage: 'implement', questions: [] })).toEqual({ mark: '⏸', label: 'stopped', tone: 'oc-wait', note: 'not clear enough' });
  expect(outcomeShown({ kind: 'write-up' })).toMatchObject({ label: 'write-up', tone: 'oc-done', note: '' });
  expect(outcomeShown({ kind: 'write-up', promoted: true })).toEqual({ mark: '✔', label: 'promoted', tone: 'oc-done', note: 'queued for implement' });
  expect(outcomeShown({ kind: 'pushed' })).toMatchObject({ label: 'pushed', tone: 'oc-done', note: '' });
  expect(outcomeShown({ kind: 'unknown' })).toMatchObject({ label: 'unknown', tone: 'oc-unknown', note: '' });
  expect(outcomeShown({ kind: 'usage limit' })).toEqual({ mark: '⏳', label: 'usage limit', tone: 'oc-wait', note: '' });
});

const H = Date.parse('2026-11-01T10:00:00Z');
const min = (m: number) => H + m * 60_000;
const iso = (ms: number) => new Date(ms).toISOString();

function issueRun(over: Partial<IssueRun> = {}): IssueRun {
  return {
    issue: 7, index: 1, startedAt: min(0), endedAt: min(10), nextAt: null, stage: 'implement', outcome: { kind: 'unknown' }, text: null, detail: null, more: null, usage,
    sessions: [], steps: [], waits: [], limited: false, ...over,
  };
}

const session = (name: string, seq: number, at: number, ms: number) =>
  ({ name, seq, at, confidence: null, limited: false, output: null, usage: { ...usage, durationMs: ms, turns: 3 } }) as IssueRun['sessions'][number];
const step = (name: string, at: number, ms: number, ok = true) => ({ step: name, start: iso(at), ms, ok });

const sum = (lanes: ReturnType<typeof lanesOf>) => lanes.flatMap((l) => l.blocks).reduce((a, b) => a + b.width, 0);

test("a run's lanes have widths that add up to 100%", () => {
  const run = issueRun({
    endedAt: min(30),
    steps: [step('setup', min(0), 60_000), step('checks', min(28), 120_000)],
    sessions: [session('gate', 1, min(1), 60_000), session('implement', 2, min(12), 16 * 60_000)],
    waits: [{ from: min(2), to: min(12) }],
  });
  const lanes = lanesOf(run, min(40));
  expect(lanes.map((l) => l.name)).toEqual(['agent', 'factory', 'you']);
  expect(sum(lanes)).toBeCloseTo(100, 6);
  const you = lanes[2].blocks[0];
  expect([you.left, you.width]).toEqual([(2 / 30) * 100, (10 / 30) * 100]);
});

test('the lanes run to the end of a wait still open: now', () => {
  const run = issueRun({
    endedAt: min(10),
    sessions: [session('implement', 1, min(0), 10 * 60_000)],
    waits: [{ from: min(10), to: null }],
  });
  const lanes = lanesOf(run, min(40));
  expect(sum(lanes)).toBeCloseTo(100, 6);
  expect(lanes[0].blocks[0].width).toBeCloseTo(25, 6);
  expect(lanes[2].blocks[0]).toMatchObject({ left: 25, width: 75 });
});

test('a gap between blocks is drawn to scale', () => {
  const run = issueRun({ endedAt: min(10), sessions: [session('gate', 1, min(0), 60_000), session('implement', 2, min(9), 60_000)] });
  const [agent] = lanesOf(run, min(40));
  expect(agent.blocks.map((b) => [b.left, b.width])).toEqual([[0, 10], [90, 10]]);
});

test('without waits there is no lane for you', () => {
  const lanes = lanesOf(issueRun({ sessions: [session('gate', 1, min(0), 10 * 60_000)] }), min(40));
  expect(lanes.map((l) => l.name)).toEqual(['agent', 'factory']);
});

test('a failed step is a failed block', () => {
  const [, factory] = lanesOf(issueRun({ steps: [step('checks', min(0), 10 * 60_000, false)] }), min(40));
  expect(factory.blocks[0].tone).toBe('b-fail');
});

test('the time waited adds the waits, an open one up to now', () => {
  expect(waitedMs(issueRun({ waits: [{ from: min(0), to: min(5) }, { from: min(10), to: null }] }), min(40))).toBe(35 * 60_000);
});

test('the timeline lists sessions, steps and waits in time order', () => {
  const run = issueRun({
    steps: [step('setup', min(0), 60_000), step('checks', min(28), 120_000, false)],
    sessions: [session('gate', 1, min(1), 60_000), session('implement', 2, min(12), 16 * 60_000)],
    waits: [{ from: min(2), to: min(12) }],
  });
  expect(timelineOf(run).map((r) => [r.kind, r.name, r.failed])).toEqual([
    ['factory', 'setup', false], ['agent', 'gate', false], ['wait', 'waited for you', false], ['agent', 'implement', false], ['factory', 'checks', true],
  ]);
});

test("a factory step's result is its row's detail", () => {
  const run = issueRun({ steps: [step('setup', min(0), 60_000), { ...step('auto-merge', min(5), 1000), result: 'not auto-merged: not simple (moderate)' }] });
  expect(timelineOf(run).map((r) => [r.name, r.detail])).toEqual([['setup', ''], ['auto-merge', 'not auto-merged: not simple (moderate)']]);
});

test("the outcome's auto-merge line comes from the run's auto-merge step", () => {
  const merge = (result: string, ok = true) => issueRun({ steps: [{ ...step('auto-merge', min(5), 1000, ok), result }] });
  expect(autoMergeShown(merge('handed to auto-merge'))).toEqual({ text: '✔ handed to auto-merge', failed: false });
  expect(autoMergeShown(merge('not auto-merged: not simple (moderate)'))).toEqual({ text: 'not auto-merged: not simple (moderate)', failed: false });
  expect(autoMergeShown(merge('not auto-merged: the merge call failed', false))).toEqual({ text: 'not auto-merged: the merge call failed', failed: true });
  expect(autoMergeShown(merge('off in the settings'))).toEqual({ text: 'auto-merge off in the settings', failed: false });
});

test('a run without an auto-merge step, as before the step was recorded, has no auto-merge line', () => {
  expect(autoMergeShown(issueRun({ steps: [step('setup', min(0), 60_000)] }))).toBeNull();
  expect(autoMergeShown(issueRun({ steps: [step('auto-merge', min(5), 1000)] }))).toBeNull();
});

test('the run shown is the one in ?run, else the newest', () => {
  const runs = [issueRun({ index: 1 }), issueRun({ index: 2 })];
  expect(shownRun(runs, '1')?.index).toBe(1);
  expect(shownRun(runs, undefined)?.index).toBe(2);
  expect(shownRun(runs, '9')?.index).toBe(2);
  expect(shownRun([], '1')).toBeUndefined();
});

test('every outcome kind has one mark, and outcomeShown draws it', () => {
  expect(OUTCOME_MARKS).toEqual({ 'pull request': '✔', stopped: '⏸', 'write-up': '✔', pushed: '✔', 'usage limit': '⏳', unknown: '?' });
  for (const kind of ['write-up', 'pushed', 'usage limit', 'unknown'] as const) expect(outcomeShown({ kind }).mark).toBe(OUTCOME_MARKS[kind]);
  expect(outcomeShown({ kind: 'stopped', label: 'x', stage: 'review', questions: [] }).mark).toBe(OUTCOME_MARKS.stopped);
});

test("a stop shows the first paragraph and the whole reason the run carries, not its own reading of the text", () => {
  const stop = '🏭 **Factory stopped (implement).**\n\nThe issue is not clear enough.\n\n**Questions**\n\n1. Which page?';
  expect(outcomeText({ kind: 'stopped', label: 'not clear enough', stage: 'implement', questions: [] }, stop, { detail: 'Given detail', more: 'Given more' }))
    .toEqual({ detail: 'Given detail', more: 'Given more' });
  expect(outcomeText({ kind: 'stopped', label: 'x', stage: null, questions: [] }, null, { detail: null, more: null })).toEqual({ detail: '', more: null });
});

test('a write-up, a push or a usage-limit wait shows the whole comment as details; a pull request shows none', () => {
  expect(outcomeText({ kind: 'write-up' }, '🏭 **Write-up**\n\nIt is easy.')).toEqual({ detail: '', more: '🏭 **Write-up**\n\nIt is easy.' });
  expect(outcomeText({ kind: 'pushed' }, 'Done.')).toEqual({ detail: '', more: 'Done.' });
  expect(outcomeText({ kind: 'usage limit' }, 'Waiting.')).toEqual({ detail: '', more: 'Waiting.' });
  expect(outcomeText({ kind: 'pull request', url: 'https://github.com/a/b/pull/1' }, '🏭 Pull request: https://github.com/a/b/pull/1')).toEqual({ detail: '', more: null });
  expect(outcomeText({ kind: 'unknown' }, null)).toEqual({ detail: '', more: null });
});

test("a session's decisions: each key of its output in words, the confidence left out as the row shows it", () => {
  expect(decisionsOf({
    confidence: 80, difficulty: 'normal', scores: { clarity: 3, size: 2 }, files: ['a.ts', 'b.ts'], missing: [],
    easy_to_undo: true, small_reach: false,
    claims: [{ claim: 'It breaks', verdict: 'holds', evidence: 'see a.ts' }],
    questions: [{ question: 'Which page?', options: ['Home', 'List'], recommended: null }],
  })).toEqual([
    { key: 'difficulty', text: 'normal' },
    { key: 'scores', text: 'clarity 3 · size 2' },
    { key: 'files', text: '- a.ts\n- b.ts' },
    { key: 'missing', text: 'none' },
    { key: 'easy to undo', text: 'yes' },
    { key: 'small reach', text: 'no' },
    { key: 'claims', text: '- claim: It breaks · verdict: holds · evidence: see a.ts' },
    { key: 'questions', text: '- question: Which page? · options: Home, List · recommended: none' },
  ]);
  expect(decisionsOf(null)).toEqual([]);
  expect(decisionsOf({ writeup: '# Findings', easy_to_undo: true })).toEqual([{ key: 'easy to undo', text: 'yes' }]);
});

test("an agent row carries its session's decisions; other rows have none", () => {
  const gate = { ...session('gate', 1, min(1), 60_000), output: { difficulty: 'hard' } };
  const run = issueRun({ steps: [step('setup', min(0), 60_000)], sessions: [gate, session('implement', 2, min(12), 60_000)] });
  expect(timelineOf(run).map((r) => r.decisions)).toEqual([[], [{ key: 'difficulty', text: 'hard' }], []]);
});

test('a testFiles step with counts is named in words, with its counts and a hover', () => {
  const run = issueRun({ steps: [{ ...step('testFiles', min(0), 1000), files: 5, passed: 3, timedOut: 1 }] });
  const [row] = timelineOf(run);
  expect([row.name, row.detail]).toEqual(['tests on the base', '5 test files · 3 pass on the base · 1 timed out']);
  expect(row.title).toBe("Runs the branch's new and changed test files on the base branch's code, one file at a time. "
    + 'A test that passes there does not show the change works.');
});

test('the timed-out part is left out when no test file timed out', () => {
  const run = issueRun({ steps: [{ ...step('testFiles', min(0), 1000), files: 1, passed: 0, timedOut: 0 }] });
  expect(timelineOf(run)[0].detail).toBe('1 test file · 0 pass on the base');
});

test("a checks step's hover lists the commands that ran and the held-out count; its detail the count and the failure", () => {
  const run = issueRun({ steps: [
    { ...step('checks', min(0), 1000, false), commands: ['npm test', 'npm run lint'], heldOut: 1, failed: 'npm run lint' },
    { ...step('checks', min(1), 1000), commands: ['npm test'], heldOut: 0, failed: null },
  ] });
  const [failed, passed] = timelineOf(run);
  expect([failed.name, failed.detail]).toEqual(['checks', '3 checks · failed: npm run lint']);
  expect(failed.title).toBe("Runs the target's checks on the branch before the push.\nnpm test\nnpm run lint\n+ 1 held-out check");
  expect([passed.detail, passed.title]).toEqual(['1 check', "Runs the target's checks on the branch before the push.\nnpm test"]);
});

test('a step written without counts has its name and hover, and no detail line', () => {
  const run = issueRun({ steps: [step('testFiles', min(0), 1000), step('checks', min(1), 1000), step('check slot', min(2), 1000)] });
  expect(timelineOf(run).map((r) => [r.name, r.detail, r.title !== ''])).toEqual([
    ['tests on the base', '', true], ['checks', '', true], ['waiting for a check slot', '', true],
  ]);
  expect(timelineOf(run)[1].title).toBe("Runs the target's checks on the branch before the push.");
});

test.each(Object.values(STEPS).flatMap((s) => ('record' in s ? [s.record] : [])))('knows the step "%s" the factory times: its row has a shown name and a hover', (name) => {
  const [row] = timelineOf(issueRun({ steps: [step(name, min(0), 1000)] }));
  expect(row.name).not.toBe('');
  expect(row.title).not.toBe('');
});

test('the auto-merge results the factory writes are the ones the outcome line words', () => {
  const merge = (result: string) => issueRun({ steps: [{ ...step('auto-merge', min(5), 1000), result }] });
  expect(autoMergeShown(merge(AUTO_MERGE_RESULTS.handed))).toEqual({ text: `✔ ${AUTO_MERGE_RESULTS.handed}`, failed: false });
  expect(autoMergeShown(merge(AUTO_MERGE_RESULTS.off))).toEqual({ text: `auto-merge ${AUTO_MERGE_RESULTS.off}`, failed: false });
});

test('an unknown step keeps its raw name and has no hover', () => {
  const [row] = timelineOf(issueRun({ steps: [step('somethingNew', min(0), 1000)] }));
  expect([row.name, row.title, row.detail]).toEqual(['somethingNew', '', '']);
});

test('a session row has the hover of its session, an unknown session none', () => {
  const rows = timelineOf(issueRun({ sessions: [session('review', 1, min(0), 1000), session('ponder', 2, min(1), 1000)] }));
  expect(rows.map((r) => [r.name, r.title])).toEqual([
    ['review', "Reviewed the branch's diff against the base. Changes no file."], ['ponder', ''],
  ]);
});

test("a step's block in the lanes has its words and its hover", () => {
  const [agent, factory] = lanesOf(issueRun({ steps: [step('testFiles', min(0), 60_000)], sessions: [session('ponder', 1, min(1), 60_000)] }), min(10));
  expect(factory.blocks[0].text).toBe('tests on the base');
  expect(factory.blocks[0].title).toContain("Runs the branch's new and changed test files");
  expect(agent.blocks[0].title).toBe('ponder');
});

test('steps seconds apart on a long axis come out as one block, each named in the hover', () => {
  const run = issueRun({
    endedAt: min(30),
    steps: [step('setup', min(0), 2000), step('checks', min(0) + 5000, 2000)],
    waits: [{ from: min(5), to: min(30) }],
  });
  const lanes = lanesOf(run, min(40));
  const factory = lanes[1].blocks;
  expect(factory).toHaveLength(1);
  expect(factory[0].text).toBe('2 steps');
  expect(factory[0].title).toContain('setup');
  expect(factory[0].title).toContain('checks');
  expect(factory[0].left).toBe(0);
  expect(factory[0].width).toBeCloseTo((7000 / (30 * 60_000)) * 100, 6);
  expect(sum(lanes)).toBeLessThanOrEqual(100 + 1e-6);
});

test('a failed step inside a combined block makes it a failed block', () => {
  const run = issueRun({ endedAt: min(30), steps: [step('setup', min(0), 2000), step('checks', min(0) + 5000, 2000, false)], waits: [{ from: min(5), to: min(30) }] });
  expect(lanesOf(run, min(40))[1].blocks.map((b) => b.tone)).toEqual(['b-fail']);
});

test('steps 1.5% of the axis apart come out as one block: the min-width of a block on a narrow lane covers that gap', () => {
  const run = issueRun({ endedAt: min(100), steps: [step('setup', min(0), 6000), step('checks', 6000 + min(1.5), 6000)] });
  const factory = lanesOf(run, min(100))[1].blocks;
  expect(factory.map((b) => b.text)).toEqual(['2 steps']);
});

test('a step inside a long step joins it, even when a short step lies between them', () => {
  const run = issueRun({ endedAt: min(30), steps: [step('setup', min(0), 10 * 60_000), step('checks', min(1), 1000), step('auto-merge', min(9), 1000)] });
  const factory = lanesOf(run, min(30))[1].blocks;
  expect(factory.map((b) => b.text)).toEqual(['3 steps']);
  expect(factory[0].width).toBeCloseTo((10 / 30) * 100, 6);
});
