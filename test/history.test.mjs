// Past runs from the log folder, with their outcome and the owner's waits from GitHub.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runsOf, outcomeOf, toldOf, stageOf, waitsOf, historyList, issueComments } from '../lib/history.mjs';
import { logPath, logCache, readLog } from '../lib/sessions.mjs';
import { stopped, didNotStart, explore, rework, pullRequest, merged, checksFixed, ciFailed, reasons, usageLimitWait, autoMergedOnPull, gateQuestions } from '../lib/comments.mjs';
import { tempDir } from './fakes/tmp.mjs';

const OWNER = 'dennis-brutski';
const H = Date.parse('2026-11-01T10:00:00Z'); // the first run starts here
const iso = (ms) => new Date(ms).toISOString();
const usage = (turns, costUsd, durationMs = 1000) => ({ turns, durationMs, costUsd, tokensIn: 100, cachedIn: 50, tokensOut: 10, models: ['m'], denials: 0, reason: 'completed' });
const session = (name, seq, at, u = usage(1, 0.1)) => ({ name, seq, at, usage: u, confidence: null, limited: false, output: null });
const step = (name, at, extra = {}) => ({ step: name, start: iso(at), ms: 500, ok: true, ...extra });

describe('runsOf', () => {
  test('a run starts at each setup step; the setup and the steps after it belong to the run about to start', () => {
    const log = {
      sessions: [session('gate', 1, H + 1000), session('implement', 2, H + 2000, usage(5, 0.4, 3000)), session('rework', 1, H + 60_000)],
      steps: [step('setup', H), step('checks', H + 6000), step('setup', H + 59_000, { stage: 'review' }), step('checks', H + 70_000)],
    };
    const runs = runsOf(7, log);
    assert.deepEqual(runs.map((r) => [r.issue, r.index, r.stage, r.sessions.map((s) => s.name), r.steps.map((s) => s.step)]), [
      [7, 1, 'implement', ['gate', 'implement'], ['setup', 'checks']],
      [7, 2, 'review', ['rework'], ['setup', 'checks']],
    ]);
    assert.deepEqual([runs[0].startedAt, runs[0].endedAt, runs[0].nextAt], [H, H + 6500, H + 59_000]);
    assert.deepEqual([runs[1].startedAt, runs[1].endedAt, runs[1].nextAt], [H + 59_000, H + 70_500, null]);
    assert.equal(runs[0].usage.turns, 6);
    assert.equal(runs[0].usage.costUsd, 0.5);
  });

  test('without setup steps (older logs) a run starts at each session with seq 1, and steps go by their time', () => {
    const log = {
      sessions: [session('gate', 1, H), session('implement', 2, H + 1000), session('gate', 1, H + 10_000), session('implement', 2, H + 11_000), session('review', 3, H + 12_000)],
      steps: [step('checks', H + 5000), step('checks', H + 20_000)],
    };
    const runs = runsOf(7, log);
    assert.deepEqual(runs.map((r) => [r.sessions.map((s) => s.seq), r.steps.map((s) => s.start)]), [
      [[1, 2], [iso(H + 5000)]],
      [[1, 2, 3], [iso(H + 20_000)]],
    ]);
  });

  test('a seq-1 session after a run that already had one starts a new run, even after a setup', () => {
    const log = { sessions: [session('gate', 1, H + 1000), session('gate', 1, H + 5000)], steps: [step('setup', H)] };
    assert.deepEqual(runsOf(7, log).map((r) => [r.startedAt, r.sessions.length, r.steps.length]), [[H, 1, 1], [H + 5000, 1, 0]]);
  });

  test('a merge run with no session is its own run, with steps only and no usage', () => {
    const log = { sessions: [session('gate', 1, H + 1000)], steps: [step('setup', H), step('setup', H + 50_000, { stage: 'merge' }), step('checks', H + 51_000)] };
    const [, run] = runsOf(7, log);
    assert.deepEqual([run.stage, run.sessions, run.steps.length], ['merge', [], 2]);
    assert.equal(run.usage.costUsd, undefined);
    assert.equal(run.usage.denials, 0);
  });

  test('the setup step names the stage; without it the first session that is not merge or fix decides', () => {
    const stage = (names, steps = [step('setup', H)]) => runsOf(1, { sessions: names.map((n, i) => session(n, i + 1, H + 1000 * (i + 1))), steps })[0].stage;
    assert.equal(stage(['merge', 'gate'], [step('setup', H, { stage: 'explore' })]), 'explore'); // the setup step wins
    assert.equal(stage(['gate', 'implement']), 'implement');
    assert.equal(stage(['implement']), 'implement');
    assert.equal(stage(['merge', 'explore']), 'explore'); // a base conflict before an explore session
    assert.equal(stage(['merge', 'gate', 'implement']), 'implement');
    assert.equal(stage(['rework', 'fix']), 'review');
    assert.equal(stage(['fix', 'rework']), 'review');
    assert.equal(stage(['fix']), 'merge');
    assert.equal(stage(['merge']), 'merge');
    assert.equal(stage([]), null); // decided by the outcome: stageOf
  });

  test('a run is limited when its last session hit the usage limit', () => {
    const limited = (name, seq, at, hit) => ({ ...session(name, seq, at), limited: hit });
    const runs = runsOf(7, { steps: [step('setup', H), step('setup', H + 59_000)],
      sessions: [limited('gate', 1, H + 1000, true), limited('implement', 2, H + 2000, false), limited('rework', 1, H + 60_000, true)] });
    assert.deepEqual(runs.map((r) => r.limited), [false, true]);
    assert.equal(runsOf(7, { steps: [step('setup', H)], sessions: [] })[0].limited, false);
  });

  test('an empty log has no runs', () => {
    assert.deepEqual(runsOf(1, { sessions: [], steps: [] }), []);
  });
});

describe('outcomeOf', () => {
  const run = { startedAt: H, nextAt: H + 3_600_000 };
  const c = (body, minutes, author = OWNER) => ({ author, body, at: iso(H + minutes * 60_000) });

  test('a pull request comment', () => {
    assert.deepEqual(outcomeOf(run, [c(pullRequest('https://github.com/me/web/pull/12'), 5), c(stopped('implement', reasons.draft('https://github.com/me/web/pull/12', '- a'), 'n'), 6)], OWNER),
      { kind: 'pull request', url: 'https://github.com/me/web/pull/12' });
  });

  test('a stop, with its label and the stage its heading names', () => {
    assert.deepEqual(outcomeOf(run, [c(stopped('review', reasons.noChanges(), 'agent:needs-human'), 5)], OWNER),
      { kind: 'stopped', label: 'no changes', stage: 'review', questions: [] });
    assert.deepEqual(outcomeOf(run, [c(didNotStart('issue was edited after it was approved', 'agent:needs-human'), 5)], OWNER),
      { kind: 'stopped', label: 'edited after approval', stage: null, questions: [] });
  });

  test("a not-clear stop carries its questions' texts, without their options", () => {
    const { text, coded } = gateQuestions([{ question: 'Should this run build that plan?', options: ['yes', 'no'], recommended: 0 }, 'Which page?']);
    const stop = stopped('gate', reasons.notClear(60, 70, text, '', '', { clarity: 3, size: 3, checkable: 3 }, coded), 'agent:needs-human');
    assert.deepEqual(outcomeOf(run, [c(stop, 5)], OWNER),
      { kind: 'stopped', label: 'not clear enough', stage: 'gate', questions: ['Should this run build that plan?', 'Which page?'] });
  });

  test('a write-up', () => {
    assert.deepEqual(outcomeOf(run, [c(explore('It is easy.', true, true), 5)], OWNER), { kind: 'write-up' });
  });

  test('a rework, a check fix or a base merge pushed', () => {
    for (const body of [rework('Done.'), checksFixed('npm test', []), merged])
      assert.deepEqual(outcomeOf(run, [c(body, 5)], OWNER), { kind: 'pushed' });
  });

  test('nothing in the run, before it or after the next run started is unknown', () => {
    const elsewhere = [c(pullRequest('https://github.com/me/web/pull/1'), -1), c(rework('Later.'), 60), c('a plain comment', 5)];
    assert.deepEqual(outcomeOf(run, elsewhere, OWNER), { kind: 'unknown' });
    assert.deepEqual(outcomeOf(run, [], OWNER), { kind: 'unknown' });
  });

  test('the last run reads up to now', () => {
    assert.deepEqual(outcomeOf({ startedAt: H, nextAt: null }, [c(merged, 600)], OWNER), { kind: 'pushed' });
  });

  test('a comment by someone else is ignored, and so is a factory comment of no listed kind', () => {
    const comments = [c(stopped('implement', reasons.noChanges(), 'n'), 2, 'mallory'), c(autoMergedOnPull({ reviewed: 'clean', lines: 3 }), 3), c(rework('Done.'), 4)];
    assert.deepEqual(outcomeOf(run, comments, OWNER), { kind: 'pushed' });
  });

  test('a run that waited for the usage limit ended in usage limit', () => {
    assert.deepEqual(outcomeOf(run, [c(usageLimitWait(H + 5 * 3_600_000), 5)], OWNER), { kind: 'usage limit' });
  });

  test('without a comment that tells, a run whose last session hit the usage limit ended in usage limit', () => {
    assert.deepEqual(outcomeOf({ ...run, limited: true }, [c('a plain comment', 5)], OWNER), { kind: 'usage limit' });
    assert.deepEqual(outcomeOf({ ...run, limited: false }, [], OWNER), { kind: 'unknown' });
  });

  test('a comment that tells more wins over the usage limit', () => {
    assert.deepEqual(outcomeOf({ ...run, limited: true }, [c(pullRequest('https://github.com/me/web/pull/12'), 5)], OWNER).kind, 'pull request');
  });

  test('the first factory comment wins, whatever order the comments come in', () => {
    assert.deepEqual(outcomeOf(run, [c(merged, 9), c(stopped('merge', reasons.noChanges(), 'n'), 4)], OWNER).kind, 'stopped');
  });
});

describe('stageOf', () => {
  test('the run stage, else the stop heading, else merge', () => {
    assert.equal(stageOf({ stage: 'explore' }, { kind: 'stopped', label: 'x', stage: 'implement', questions: [] }), 'explore');
    assert.equal(stageOf({ stage: null }, { kind: 'stopped', label: 'setup failed', stage: 'implement', questions: [] }), 'implement');
    assert.equal(stageOf({ stage: null }, { kind: 'stopped', label: 'x', stage: null, questions: [] }), 'merge');
    assert.equal(stageOf({ stage: null }, { kind: 'unknown' }), 'merge');
  });

  test('a stop whose heading names no stage, such as the CI stop, falls back to merge', () => {
    assert.equal(stageOf({ stage: null }, { kind: 'stopped', label: 'x', stage: 'CI', questions: [] }), 'merge');
    const ci = outcomeOf({ startedAt: H, nextAt: null }, [{ author: OWNER, body: ciFailed('https://github.com/me/web/pull/12', null, 'agent:needs-human', 'agent:review'), at: iso(H + 60_000) }], OWNER);
    assert.equal(stageOf({ stage: null }, ci), 'merge');
  });
});

describe('waitsOf', () => {
  const e = (issue, event, minutes) => ({ issue, event, at: iso(H + minutes * 60_000) });
  const at = (minutes) => H + minutes * 60_000;

  test('labeled then unlabeled is one wait', () => {
    assert.deepEqual(waitsOf([e(7, 'labeled', 1), e(7, 'unlabeled', 30)], 7), [{ from: at(1), to: at(30) }]);
  });

  test('labeled twice gives two waits; a second label while it waits does not start another', () => {
    const events = [e(7, 'unlabeled', 50), e(7, 'labeled', 40), e(7, 'labeled', 1), e(7, 'labeled', 2), e(7, 'unlabeled', 30)]; // any order
    assert.deepEqual(waitsOf(events, 7), [{ from: at(1), to: at(30) }, { from: at(40), to: at(50) }]);
  });

  test('still labeled waits until now (to: null); other items and a removal without a label are left out', () => {
    assert.deepEqual(waitsOf([e(7, 'unlabeled', 0), e(8, 'labeled', 1), e(7, 'labeled', 5)], 7), [{ from: at(5), to: null }]);
    assert.deepEqual(waitsOf([], 7), []);
  });

  test('closing the item ends its wait, though the label stays on; reopening it with the label on waits again', () => {
    assert.deepEqual(waitsOf([e(7, 'labeled', 1), e(7, 'closed', 20)], 7), [{ from: at(1), to: at(20) }]);
    const events = [e(7, 'labeled', 1), e(7, 'closed', 20), e(7, 'reopened', 40), e(7, 'unlabeled', 50)];
    assert.deepEqual(waitsOf(events, 7), [{ from: at(1), to: at(20) }, { from: at(40), to: at(50) }]);
  });

  test('a label added while the item is closed starts no wait until it is reopened', () => {
    assert.deepEqual(waitsOf([e(7, 'closed', 1), e(7, 'labeled', 5)], 7), []);
    assert.deepEqual(waitsOf([e(7, 'closed', 1), e(7, 'labeled', 5), e(7, 'reopened', 9)], 7), [{ from: at(9), to: null }]);
    assert.deepEqual(waitsOf([e(7, 'labeled', 1), e(7, 'closed', 5), e(7, 'unlabeled', 6), e(7, 'reopened', 9)], 7), [{ from: at(1), to: at(5) }]);
  });
});

describe('historyList', () => {
  const write = (file, text) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
  const result = (turns) => JSON.stringify({ type: 'result', num_turns: turns, total_cost_usd: 0.1 * turns, usage: { input_tokens: 10, output_tokens: 1 } });
  const stepLine = (at, extra = {}) => `${JSON.stringify(step('setup', at, extra))}\n`;

  test("every issue's runs, newest first, without their sessions and steps but with how many", () => {
    const logs = join(tempDir('history-'), 'logs');
    write(logPath(join(logs, 'issue-3'), 1, 'gate', H + 1000), result(2));
    write(logPath(join(logs, 'issue-3'), 2, 'implement', H + 2000), result(4));
    write(logPath(join(logs, 'issue-3'), 1, 'rework', H + 30_000), result(1));
    write(join(logs, 'issue-3', 'steps.jsonl'), stepLine(H, { stage: 'implement' }) + stepLine(H + 29_000, { stage: 'review' }));
    write(logPath(join(logs, 'issue-5'), 1, 'explore', H + 10_000), result(3));
    const list = historyList(logs);
    assert.deepEqual(list.map((r) => [r.issue, r.index, r.stage, r.sessionCount, r.stepCount, r.usage.turns]), [
      [3, 2, 'review', 1, 1, 1],
      [5, 1, 'explore', 1, 0, 3],
      [3, 1, 'implement', 2, 1, 6],
    ]);
    assert.deepEqual(list.map((r) => r.limited), [false, false, false]);
    for (const r of list) assert.ok(!('sessions' in r) && !('steps' in r));
  });

  test('no logs folder is no runs', () => {
    assert.deepEqual(historyList(join(tempDir('history-none-'), 'logs')), []);
  });

  // A kept cache whose reads are counted: each file it read, in order.
  const counted = () => {
    const reads = [];
    const cache = logCache((file) => { reads.push(file); return readLog(file); });
    return { cache, reads };
  };

  test('two reads of the same unchanged logs read each log file once, and answer the same', () => {
    const logs = join(tempDir('history-kept-'), 'logs');
    const files = [logPath(join(logs, 'issue-3'), 1, 'gate', H + 1000), logPath(join(logs, 'issue-3'), 2, 'implement', H + 2000),
      join(logs, 'issue-3', 'steps.jsonl'), logPath(join(logs, 'issue-5'), 1, 'explore', H + 10_000)];
    write(files[0], result(2));
    write(files[1], result(4));
    write(files[2], stepLine(H, { stage: 'implement' }));
    write(files[3], result(3));
    const { cache, reads } = counted();
    const first = historyList(logs, cache);
    const second = historyList(logs, cache);
    assert.deepEqual(second, first);
    assert.deepEqual(first, historyList(logs));
    // issue-5 has no steps.jsonl: that it is not there is kept too.
    assert.deepEqual([...reads].sort(), [...files, join(logs, 'issue-5', 'steps.jsonl')].sort());
  });

  test('after a log file is appended to, the next read shows its new run', () => {
    const logs = join(tempDir('history-append-'), 'logs');
    const steps = join(logs, 'issue-3', 'steps.jsonl');
    write(logPath(join(logs, 'issue-3'), 1, 'gate', H + 1000), result(2));
    write(steps, stepLine(H, { stage: 'implement' }));
    const { cache } = counted();
    assert.equal(historyList(logs, cache).length, 1);
    appendFileSync(steps, stepLine(H + 29_000, { stage: 'review' }));
    write(logPath(join(logs, 'issue-3'), 1, 'rework', H + 30_000), result(1));
    assert.deepEqual(historyList(logs, cache).map((r) => [r.index, r.stage, r.sessionCount]), [[2, 'review', 1], [1, 'implement', 1]]);
  });

  test('a steps.jsonl that was not there is read once it is', () => {
    const logs = join(tempDir('history-steps-'), 'logs');
    write(logPath(join(logs, 'issue-3'), 1, 'gate', H + 1000), result(2));
    const { cache } = counted();
    assert.deepEqual(historyList(logs, cache).map((r) => r.stepCount), [0]);
    write(join(logs, 'issue-3', 'steps.jsonl'), stepLine(H, { stage: 'implement' }));
    assert.deepEqual(historyList(logs, cache).map((r) => [r.stage, r.stepCount]), [['implement', 1]]);
  });

  test('a session log that is written again with more in it is read again', () => {
    const logs = join(tempDir('history-grow-'), 'logs');
    const file = logPath(join(logs, 'issue-3'), 1, 'gate', H + 1000);
    write(file, result(2));
    const { cache } = counted();
    assert.equal(historyList(logs, cache)[0].usage.turns, 2);
    write(file, result(12));
    assert.equal(historyList(logs, cache)[0].usage.turns, 12);
  });

  test('after a log file is deleted, the next read no longer shows its runs', () => {
    const logs = join(tempDir('history-gone-'), 'logs');
    write(logPath(join(logs, 'issue-3'), 1, 'gate', H + 1000), result(2));
    const gone = logPath(join(logs, 'issue-5'), 1, 'explore', H + 10_000);
    write(gone, result(3));
    const { cache } = counted();
    assert.deepEqual(historyList(logs, cache).map((r) => r.issue), [5, 3]);
    rmSync(gone);
    assert.deepEqual(historyList(logs, cache).map((r) => r.issue), [3]);
  });
});

describe('issueComments', () => {
  const c = (on, body, author = OWNER) => ({ author, body, at: iso(H), on });

  test("the issue's comments and those on its factory pull request, found by the pull request comment", () => {
    const all = [c(7, 'start'), c(7, pullRequest('https://github.com/me/web/pull/12')), c(12, rework('Done.')), c(13, 'other'), c(8, 'other')];
    const r = issueComments(all, 7, OWNER);
    assert.deepEqual(r.pullRequest, { number: 12, url: 'https://github.com/me/web/pull/12' });
    assert.deepEqual(r.comments.map((x) => [x.on, x.body.slice(0, 5)]), [[7, 'start'], [7, '🏭 Pu'], [12, '🏭 **']]);
  });

  test('without a pull request comment by the owner only the issue counts', () => {
    const all = [c(7, pullRequest('https://github.com/me/web/pull/12'), 'mallory'), c(12, rework('Done.'))];
    const r = issueComments(all, 7, OWNER);
    assert.equal(r.pullRequest, null);
    assert.deepEqual(r.comments.map((x) => x.on), [7]);
  });
});

describe('toldOf', () => {
  const run = { startedAt: H, nextAt: H + 3_600_000 };
  const c = (body, minutes, author = OWNER) => ({ author, body, at: iso(H + minutes * 60_000) });

  test('gives the outcome with the text of the comment that told it', () => {
    const stop = stopped('implement', reasons.noChanges(), 'agent:needs-human');
    assert.deepEqual(toldOf(run, [c(merged, 9), c(stop, 4)], OWNER), { outcome: { kind: 'stopped', label: 'no changes', stage: 'implement', questions: [] }, text: stop });
    const writeup = explore('It is easy.', true, true);
    assert.deepEqual(toldOf(run, [c(writeup, 5)], OWNER), { outcome: { kind: 'write-up' }, text: writeup });
  });

  test('a usage-limit wait gives its own text; no comment gives none', () => {
    const wait = usageLimitWait(H + 5 * 3_600_000);
    assert.deepEqual(toldOf(run, [c(wait, 5)], OWNER), { outcome: { kind: 'usage limit' }, text: wait });
    assert.deepEqual(toldOf({ ...run, limited: true }, [], OWNER), { outcome: { kind: 'usage limit' }, text: null });
    assert.deepEqual(toldOf(run, [c('a plain comment', 5)], OWNER), { outcome: { kind: 'unknown' }, text: null });
  });
});
