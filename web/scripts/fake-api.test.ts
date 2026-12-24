// @vitest-environment node
// The fake factory runs the cockpit's real routes: these check it answers as the factory does, from its fake GitHub
// data and log folders, and that the scenes e2e and the screenshots rely on are there.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import type { CockpitState } from '../src/types';
import { type FakeApi, SETUP_SHA, startFakeApi } from './fake-api';

let dist: string;
let api: FakeApi;

beforeEach(async () => {
  dist = mkdtempSync(join(tmpdir(), 'fake-api-dist-'));
  api = await startFakeApi({ dist });
});
afterEach(async () => {
  await api.close();
  rmSync(dist, { recursive: true, force: true });
});

/** One request to a fake as its page sends it: with the cookie its link gives, and the page's origin. */
async function ask(fake: FakeApi, path: string, init: { method?: string; type?: string; body?: string; signal?: AbortSignal } = {}) {
  const { type = 'application/json', ...rest } = init;
  const login = await fetch(fake.link, { redirect: 'manual' });
  const cookie = login.headers.get('set-cookie')!.split(';')[0];
  return fetch(fake.base + path, { ...rest, headers: { cookie, origin: fake.base, 'content-type': type } });
}

/** One request to the fake: its status and JSON answer. A body is sent as JSON. */
async function call(method: string, path: string, body?: unknown) {
  const res = await ask(api, path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

test('stopping a running run answers 200; one that does not run answers 409, as the factory does', async () => {
  expect(await call('POST', '/api/runs/score-pad/214/stop')).toEqual({ status: 200, body: { stopped: 214 } });
  expect((await call('POST', '/api/runs/score-pad/207/stop')).status).toBe(409);
});

test('the fake serves one target, score-pad: its item routes name it, and another target is a 404', async () => {
  expect((await call('POST', '/api/runs/214/stop')).status).toBe(404);
  expect((await call('POST', '/api/items/nope/398/retry', {})).status).toBe(404);
  const { body } = await call('GET', '/api/inbox');
  expect([body.stopped[0].target, body.stopped[0].repo, body.failed]).toEqual(['score-pad', 'dennis-brutski/score-pad', []]);
  expect(Object.keys(body.open)).toEqual(['score-pad']);
  const history = await call('GET', '/api/history');
  expect([history.body.runs[0].target, history.body.runs[0].repo]).toEqual(['score-pad', 'dennis-brutski/score-pad']);
});

test('approving setup for an item that waits for no setup answers 409', async () => {
  expect((await call('POST', '/api/items/score-pad/398/approve-setup', { sha: SETUP_SHA })).status).toBe(409);
});

test('a path part that is not digits finds no route', async () => {
  expect((await call('GET', '/api/history/score-pad/abc')).status).toBe(404);
  expect((await call('POST', '/api/runs/score-pad/x214/stop')).status).toBe(404);
});

test('the stats take any days from 1 to 365, and refuse others', async () => {
  const r = await call('GET', '/api/stats?days=14');
  expect(r.status).toBe(200);
  expect([r.body.days, r.body.pullRequestsByDay.length]).toEqual([14, 14]);
  expect(r.body.totals.pullRequests).toBeGreaterThan(0);
  expect(r.body.stopsByCause.length).toBeGreaterThan(0);
  expect((await call('GET', '/api/stats?days=0')).status).toBe(400);
});

test('the 30 days of stats show every pull request series, cost and machine time on most days, and some rework', async () => {
  const { body } = await call('GET', '/api/stats?days=30');
  type Day = { merged: number; open: number; draft: number; closedUnmerged: number };
  const days: Day[] = body.pullRequestsByDay;
  for (const series of ['merged', 'open', 'draft', 'closedUnmerged'] as const) {
    expect(days.some((d) => d[series] > 0), series).toBe(true);
  }
  expect(body.costByDay.filter((d: { costUsd: number }) => d.costUsd > 0).length).toBeGreaterThanOrEqual(20);
  const weeks: { machineMs: number }[] = body.timeByWeek;
  expect(weeks.filter((w) => w.machineMs > 0).length).toBeGreaterThanOrEqual(weeks.length - 1);
  expect(body.rework.issues).toBeGreaterThanOrEqual(20);
  expect(body.rework.reworked).toBeGreaterThan(1);
});

test('a route that throws answers 500 with the factory\'s error, as lib/web.mjs does, and the fake goes on', async () => {
  await api.close();
  api = await startFakeApi({ dist, history: 'throw' });
  expect(await call('GET', '/api/history')).toEqual({ status: 500, body: { error: 'the cockpit hit an error; see the terminal' } });
  expect((await call('GET', '/api/history/score-pad/198')).status).toBe(200);
});

test('the inbox works out each card from the stop comments and labels', async () => {
  const { status, body } = await call('GET', '/api/inbox');
  expect(status).toBe(200);
  expect(body.stopped.map((s: { number: number }) => s.number)).toEqual([407, 401, 398]);
  const [, unclear, failed] = body.stopped;
  expect([unclear.label, unclear.stage, unclear.confidence, unclear.needs]).toEqual(['not clear enough', 'gate', 85, 70]);
  expect(unclear.blockers).toEqual({
    contradictions: ['The title says three players, the body says "up to four".'], wrongClaims: [], low: ['checkable'],
    questions: ['Does the third player get their own column, or do rounds rotate the dealer across three?', 'What happens to games saved with two players?'],
  });
  expect([failed.label, failed.reworks]).toEqual(['a check failed', 2]);
  expect(body.setup.map((s: { number: number; sha: string; files: string[] }) => [s.number, s.sha, s.files]))
    .toEqual([[407, SETUP_SHA, ['package.json', 'package-lock.json']]]);
  expect(body.ready.map((r: { number: number }) => r.number)).toEqual([430]);
  expect(body.queued.map((q: { number: number; waitsFor: string[] }) => [q.number, q.waitsFor])).toEqual([[420, []], [423, ['#420']]]);
});

test('a retried item leaves the inbox, and an approved issue leaves the ready list', async () => {
  expect(await call('POST', '/api/items/score-pad/398/retry', {})).toEqual({ status: 200, body: { retried: 398 } });
  expect(await call('POST', '/api/issues/score-pad/430/approve', { stage: 'implement' })).toEqual({ status: 200, body: { approved: 430, stage: 'implement' } });
  const { body } = await call('GET', '/api/inbox');
  expect(body.stopped.map((s: { number: number }) => s.number)).toEqual([407, 401]);
  expect(body.ready).toEqual([]);
});

test('the setup diff of #407 is its fixed diff, and approving its commit takes it out of the inbox', async () => {
  const diff = await call('GET', '/api/items/score-pad/407/setup-diff');
  expect([diff.status, diff.body.sha, diff.body.diff]).toEqual([200, SETUP_SHA, expect.stringContaining('diff --git a/package.json')]);
  expect(await call('POST', '/api/items/score-pad/407/approve-setup', { sha: SETUP_SHA })).toEqual({ status: 200, body: { approvedSetup: 407, sha: SETUP_SHA } });
  expect((await call('GET', '/api/inbox')).body.setup).toEqual([]);
});

test('History lists #207\'s and #198\'s runs newest first, then one run for each past issue of Stats', async () => {
  const { status, body } = await call('GET', '/api/history');
  expect(status).toBe(200);
  type Listed = { issue: number; index: number; stage: string; title: string; outcome: { kind: string } };
  const runs: Listed[] = body.runs;
  expect(runs.slice(0, 3).map((r) => [r.issue, r.index, r.stage, r.title])).toEqual([
    [207, 2, 'review', 'Sort players by score'], [207, 1, 'implement', 'Sort players by score'], [198, 1, 'implement', 'Undo the last round'],
  ]);
  expect(runs.slice(0, 3).map((r) => r.outcome.kind)).toEqual(['pull request', 'stopped', 'pull request']);
  const past = runs.slice(3);
  expect(past.length).toBe(77);
  expect(past.every((r) => r.issue > 100 && r.issue <= 190 && r.index === 1 && r.stage === 'implement')).toBe(true);
});

test('one run\'s history has its sessions, its waits and its pull request; #198\'s was auto-merged', async () => {
  const sorted = await call('GET', '/api/history/score-pad/207');
  expect(sorted.status).toBe(200);
  const [first, second] = sorted.body.runs;
  expect([first.outcome.label, first.sessions[0].confidence, first.waits.length]).toEqual(['not clear enough', 55, 1]);
  expect(second.sessions.map((s: { name: string }) => s.name)).toEqual(['rework', 'fix']);
  expect(sorted.body.pullRequest).toMatchObject({ number: 208, autoMerged: false, mergedAt: null });
  const undo = await call('GET', '/api/history/score-pad/198');
  expect(undo.body.pullRequest).toMatchObject({ number: 199, autoMerged: true, mergedBy: 'dennis-brutski' });
  expect((await call('GET', '/api/history/score-pad/430')).status).toBe(404);
});

test('settings start with no page change; a change shows as the page\'s, and its reset takes it back', async () => {
  const value = (r: { body: { settings: { key: string; value: unknown; source: string }[] } }) =>
    r.body.settings.find((s) => s.key === 'sessionIdleMin');
  const start = await call('GET', '/api/settings');
  expect(start.body.settings.filter((s: { source: string }) => s.source === 'page')).toEqual([]);
  expect(value(start)).toMatchObject({ value: 25, editable: true });
  expect(value(await call('PATCH', '/api/settings', { sessionIdleMin: 40 }))).toMatchObject({ value: 40, source: 'page' });
  expect(value(await call('DELETE', '/api/settings/sessionIdleMin'))).toMatchObject({ value: 25, source: 'config' });
  expect((await call('PATCH', '/api/settings', { repo: 'x/y' })).status).toBe(400);
});

test('a request without the cookie gets 401', async () => {
  expect((await fetch(`${api.base}/api/inbox`)).status).toBe(401);
  expect((await call('GET', '/api/inbox')).status).toBe(200);
});

test('a write without the page\'s origin gets 403', async () => {
  const login = await fetch(api.link, { redirect: 'manual' });
  const headers = { cookie: login.headers.get('set-cookie')!.split(';')[0], 'content-type': 'application/json' };
  expect((await fetch(`${api.base}/api/runs/score-pad/214/stop`, { method: 'POST', headers })).status).toBe(403);
  expect((await call('POST', '/api/runs/score-pad/214/stop')).status).toBe(200);
});

test('close ends at once with a request left open', async () => {
  const hanging = await startFakeApi({ dist, history: 'hang' });
  let ended = false;
  const left = ask(hanging, '/api/history').then(() => 'answered', () => 'cut off').finally(() => { ended = true; });
  await new Promise((done) => setTimeout(done, 100));
  expect(ended, 'the request should still be open').toBe(false);
  const start = Date.now();
  await hanging.close();
  expect(Date.now() - start).toBeLessThan(1000);
  expect(await left).toBe('cut off');
});

test('a write that is not JSON is refused with 400', async () => {
  const res = await ask(api, '/api/items/score-pad/398/retry', { method: 'POST', type: 'text/plain', body: '{}' });
  expect(res.status).toBe(400);
});

test('with history: hang, /api/history never answers, and one run\'s page still does', async () => {
  await api.close();
  api = await startFakeApi({ dist, history: 'hang' });
  await expect(ask(api, '/api/history', { signal: AbortSignal.timeout(300) })).rejects.toThrow();
  expect((await call('GET', '/api/history/score-pad/198')).status).toBe(200);
});

test("the live state's runs are score-pad's", async () => {
  const ctrl = new AbortController();
  const res = await ask(api, '/api/events', { signal: ctrl.signal });
  const reader = res.body!.getReader();
  let text = '';
  while (!text.includes('\n\n')) text += new TextDecoder().decode((await reader.read()).value);
  ctrl.abort();
  const state = JSON.parse(text.split('data: ')[1]);
  expect(state.runs.map((r: { target: string }) => r.target)).toEqual(['score-pad', 'score-pad', 'score-pad']);
});

test('with repos the fake serves three targets, one of them halted, and knows a paused one', async () => {
  const several = await startFakeApi({ dist, repos: true });
  try {
    const get = async (path: string) => (await ask(several, path)).json();
    const { targets } = await get('/api/targets');
    expect(targets.map((t: { target: string; state: string }) => [t.target, t.state])).toEqual([
      ['score-pad', 'running'], ['job-search', 'running'], ['issue-to-pr-factory', 'halted'], ['gin-rummy-vs-llm', 'paused'],
    ]);
    expect(targets[2].error).toBeTruthy();
    expect(targets[0].warnings.length).toBeGreaterThan(0);
    const inbox = await get('/api/inbox');
    expect(new Set(inbox.stopped.map((s: { target: string }) => s.target))).toEqual(new Set(['score-pad', 'job-search']));
    expect(new Set(inbox.queued.map((s: { target: string }) => s.target))).toEqual(new Set(['score-pad', 'job-search']));
    const history = await get('/api/history');
    expect(new Set(history.runs.map((r: { target: string }) => r.target))).toEqual(new Set(['score-pad', 'job-search']));
    expect((await ask(several, '/api/stats?target=job-search')).status).toBe(200);
  } finally {
    await several.close();
  }
});

test('with repos the live state names the served targets, its runs and its warnings carry their target', async () => {
  const several = await startFakeApi({ dist, repos: true });
  const ac = new AbortController();
  try {
    const res = await ask(several, '/api/events', { signal: ac.signal });
    const reader = res.body!.getReader();
    let text = '';
    while (!text.includes('\n\n')) text += new TextDecoder().decode((await reader.read()).value);
    const state = JSON.parse(/data: (.*)/.exec(text)![1]);
    expect(state.targets.map((t: { target: string }) => t.target)).toEqual(['score-pad', 'job-search', 'issue-to-pr-factory']);
    expect(state.warningTargets).toHaveLength(state.warnings.length);
    expect(state.warningTargets).toContain('score-pad');
    expect(new Set(state.runs.filter((r: { status: string }) => r.status === 'running').map((r: { target: string }) => r.target)))
      .toEqual(new Set(['score-pad', 'job-search']));
    expect((await ask(several, '/api/runs/job-search/219/stop', { method: 'POST', body: '{}' })).status).toBe(200);
  } finally {
    ac.abort();
    await several.close();
  }
});

test('without repos the state names no targets', async () => {
  const ac = new AbortController();
  const res = await ask(api, '/api/events', { signal: ac.signal });
  const reader = res.body!.getReader();
  let text = '';
  while (!text.includes('\n\n')) text += new TextDecoder().decode((await reader.read()).value);
  ac.abort();
  const state = JSON.parse(/data: (.*)/.exec(text)![1]);
  expect(state.targets).toBeUndefined();
  expect((await call('GET', '/api/targets')).body.targets.map((t: { target: string }) => t.target)).toEqual(['score-pad']);
});

test('a step added to a run goes to the open live stream as a new state, with the step last in its activity', async () => {
  const ac = new AbortController();
  const res = await ask(api, '/api/events', { signal: ac.signal });
  const reader = res.body!.getReader();
  let text = '';
  while (!text.includes('\n\n')) text += new TextDecoder().decode((await reader.read()).value);
  api.addStep(214, '⚙ npm test');
  while (text.split('\n\n').length < 3) text += new TextDecoder().decode((await reader.read()).value);
  ac.abort();
  const state = JSON.parse(text.split('\n\n')[1].split('data: ')[1]);
  const run = state.runs.find((r: { issue: number }) => r.issue === 214);
  expect(run.step).toBe('⚙ npm test');
  expect(run.activity.at(-1).text).toBe('⚙ npm test');
  expect(run.activity.at(-2).text).toMatch(/Write the score storage/);
});

test('the live state keeps its times from one state to the next', async () => {
  const read = async () => {
    const ac = new AbortController();
    const res = await ask(api, '/api/events', { signal: ac.signal });
    const reader = res.body!.getReader();
    let text = '';
    while (!text.includes('\n\n')) text += new TextDecoder().decode((await reader.read()).value);
    ac.abort();
    return JSON.parse(text.split('data: ')[1]).runs[0].activity;
  };
  const first = await read();
  await new Promise((done) => setTimeout(done, 20));
  expect(await read()).toEqual(first);
});

/** The first state on the live stream. */
async function liveState(fake: FakeApi): Promise<CockpitState> {
  const ac = new AbortController();
  const res = await ask(fake, '/api/events', { signal: ac.signal });
  const reader = res.body!.getReader();
  let text = '';
  while (!text.includes('\n\n')) text += new TextDecoder().decode((await reader.read()).value);
  ac.abort();
  return JSON.parse(text.split('data: ')[1]);
}

test.each([false, true])('the last activity line of each running run is its step, and the scenes are there (repos: %s)', async (repos) => {
  const fake = await startFakeApi({ dist, repos });
  try {
    const state = await liveState(fake);
    const running = state.runs.filter((r) => r.status === 'running');
    expect(running.map((r) => [r.issue, r.target])).toEqual([[214, 'score-pad'], [219, repos ? 'job-search' : 'score-pad']]);
    for (const r of running) {
      expect(r.step, `#${r.issue}`).toBeTruthy();
      expect(r.activity.at(-1), `#${r.issue}`).toMatchObject({ text: r.step, at: r.lastStepAt });
    }
    expect(state.runs[0].steps.map((s) => [s.name, s.failed])).toEqual([
      ['setup', false], ['gate', false], ['implement', false], ['review', false], ['brakes', false], ['checks', true], ['fix', false],
    ]);
    expect(state.runs[2]).toMatchObject({ issue: 207, status: 'done' });
    expect([state.phase, state.warnings.length]).toEqual(['running', 1]);
  } finally {
    await fake.close();
  }
});

test("the activity of each run has its setup line, as the factory's own state does", async () => {
  const { runs } = await liveState(api);
  for (const r of runs) expect(r.activity[0], `#${r.issue}`).toEqual({ session: 'factory', text: 'setup', at: r.steps[0].at });
});

test('a step for an issue that does not run is an error, not a step nobody sees', () => {
  expect(() => api.addStep(207, '⚙ npm test')).toThrow('#207 does not run');
});

test('a finished checks step says what it ran and which one failed', async () => {
  const { runs } = await liveState(api);
  const checks = runs[0].activity.find((a) => a.text === 'checks');
  expect(checks?.detail?.items.map((i) => [i.name, i.ok])).toEqual([['npm test', true], ['npm run e2e', false]]);
});

test.each([
  ['checks', 'checks', 'npm run typecheck'], ['quiet', 'checks and held-out checks', 'bash tool/check.sh'], ['longer', 'checks and held-out checks', 'bash tool/check.sh'],
  ['held-out', 'checks and held-out checks', '2 held-out checks'], ['base', 'tests on the base', 'test/checks.test.mjs'], ['push', 'push', undefined],
] as const)('the scene %s has #219 in the step %s, running %s', async (scene, step, running) => {
  const fake = await startFakeApi({ dist, scene });
  try {
    const run = (await liveState(fake)).runs.find((r) => r.issue === 219);
    expect(run?.step).toBe(step);
    expect(run?.activity.at(-1)?.detail?.items.find((i) => i.startedAt !== null && i.endedAt === null)?.name).toBe(running);
  } finally {
    await fake.close();
  }
});

test('a line of output added to a running check is in its step', async () => {
  const fake = await startFakeApi({ dist, scene: 'quiet' });
  try {
    fake.addOutput(219, 'ok 1');
    expect((await liveState(fake)).runs.find((r) => r.issue === 219)?.activity.at(-1)?.detail?.output).toEqual(['ok 1']);
  } finally {
    await fake.close();
  }
});

test('with liveLogs, the steps route has the running run of #214 only; without them it is a 404, as before a first step ends', async () => {
  expect((await call('GET', '/api/runs/score-pad/214/steps')).status).toBe(404);
  const live = await startFakeApi({ dist, liveLogs: true });
  try {
    const { sessions, steps } = await (await ask(live, '/api/runs/score-pad/214/steps')).json();
    expect(sessions.map((s: { name: string; output: { verdict?: string } }) => [s.name, s.output.verdict])).toEqual([['gate', undefined], ['implement', undefined], ['review', 'findings']]);
    expect(steps.map((s: { step: string }) => s.step)).toEqual(['setup', 'checks']);
  } finally {
    await live.close();
  }
});
