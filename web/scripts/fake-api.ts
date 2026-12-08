// The fake factory that `npm run shots` and `npm run e2e` run the built page against: the built page, any other path
// its index, and the cockpit's routes with fixed data. It records each request it gets and answers writes too, keeping
// what they change (a retried item leaves the inbox, a changed setting shows as the page's) until it is closed.
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import type { CockpitState, HistoryIssue, HistoryItem, Inbox, Run, Settings, Stats } from '../src/types';

// Two running runs (one in its second round after failed checks), one ended run and a warning, timed back from now.
function stateAt(now: number): CockpitState {
  const ago = (s: number) => now - s * 1000;
  const run = (r: Partial<Run> & Pick<Run, 'issue' | 'stage' | 'title' | 'status' | 'startedAt'>): Run => ({
    session: null, step: null, lastStepAt: null, endedAt: null, end: null, costUsd: 0, tokensIn: 0, cachedIn: 0, tokensOut: 0,
    denials: 0, sessions: 0, steps: [], activity: [], ...r,
  });
  return {
    repo: 'dennis-brutski/score-pad', phase: 'running', poll: null, nextCheckAt: null,
    warnings: ['heldOutDir is not set: pull requests are never auto-merged.'],
    runs: [
      run({
        issue: 214, stage: 'implement', title: 'Keep the scores when the page reloads', status: 'running', startedAt: ago(1472),
        session: 'fix', step: '✏ src/storage.js', lastStepAt: ago(12), costUsd: 1.84, tokensIn: 412_000, cachedIn: 380_000, tokensOut: 18_400, sessions: 4,
        steps: [
          { name: 'setup', kind: 'factory', at: ago(1472), failed: false }, { name: 'gate', kind: 'agent', at: ago(1440), failed: false },
          { name: 'implement', kind: 'agent', at: ago(1380), failed: false }, { name: 'review', kind: 'agent', at: ago(700), failed: false },
          { name: 'brakes', kind: 'factory', at: ago(420), failed: false }, { name: 'checks', kind: 'factory', at: ago(418), failed: true },
          { name: 'fix', kind: 'agent', at: ago(233), failed: false },
        ],
        activity: [
          { session: 'factory', text: 'checks', at: ago(418) }, { session: 'fix', text: '🧠 thinking', at: ago(230) },
          { session: 'fix', text: '📖 test/storage.test.js', at: ago(200) }, { session: 'fix', text: '⚙ node --test test/storage.test.js', at: ago(120) },
          { session: 'fix', text: '✏ src/storage.js', at: ago(12) },
        ],
      }),
      run({
        issue: 219, stage: 'review', title: 'Show the dealer for each hand', status: 'running', startedAt: ago(310),
        session: 'rework', step: '📖 src/round.js', lastStepAt: ago(4), costUsd: 0.42, tokensIn: 96_000, cachedIn: 81_000, tokensOut: 3_100, sessions: 1,
        steps: [{ name: 'setup', kind: 'factory', at: ago(310), failed: false }, { name: 'rework', kind: 'agent', at: ago(290), failed: false }],
        activity: [{ session: 'rework', text: '🧠 thinking', at: ago(288) }, { session: 'rework', text: '📖 src/round.js', at: ago(4) }],
      }),
      run({
        issue: 207, stage: 'implement', title: 'Sort players by score', status: 'done', startedAt: ago(5400), endedAt: ago(3900),
        end: 'pull request #208', costUsd: 2.31, tokensIn: 530_000, cachedIn: 490_000, tokensOut: 21_000, sessions: 3,
        steps: [
          { name: 'setup', kind: 'factory', at: ago(5400), failed: false }, { name: 'gate', kind: 'agent', at: ago(5370), failed: false },
          { name: 'implement', kind: 'agent', at: ago(5300), failed: false }, { name: 'review', kind: 'agent', at: ago(4500), failed: false },
          { name: 'brakes', kind: 'factory', at: ago(4100), failed: false }, { name: 'checks', kind: 'factory', at: ago(4098), failed: false },
          { name: 'push', kind: 'factory', at: ago(3920), failed: false }, { name: 'pull request', kind: 'factory', at: ago(3910), failed: false },
        ],
      }),
    ],
  };
}

// The idle limit for "Since last step", which the page may change, and one trust setting it may not.
const SETTINGS: Settings = {
  settings: [
    { key: 'sessionIdleMin', value: 25, source: 'default', editable: true, applies: 'now', fileValue: 25 },
    // No setting starts on the page: the e2e test expects only its own change to show 'page' and a reset button.
    { key: 'pollSec', value: 120, source: 'local', editable: true, applies: 'now', fileValue: 120 },
    { key: 'maxParallel', value: 3, source: 'local', editable: true, applies: 'now', fileValue: 3 },
    { key: 'maxParallelChecks', value: 1, source: 'default', editable: true, applies: 'restart', fileValue: 1 },
    { key: 'model', value: 'opus', source: 'default', editable: true, applies: 'next session', fileValue: 'opus' },
    { key: 'gateModel', value: 'sonnet', source: 'default', editable: true, applies: 'next session', fileValue: 'sonnet' },
    { key: 'maxBudgetUsd', value: 5, source: 'local', editable: true, applies: 'next session', fileValue: 5 },
    { key: 'confidenceThreshold', value: 70, source: 'default', editable: true, applies: 'next session', fileValue: 70 },
    {
      key: 'turns', value: { gate: 30, review: 60, explore: 80, implement: 80 }, source: 'default', editable: true,
      applies: 'next session', fileValue: { gate: 30, review: 60, explore: 80, implement: 80 },
    },
    { key: 'target', value: 'score-pad', source: 'local', editable: false, applies: 'restart' },
    { key: 'repo', value: 'dennis-brutski/score-pad', source: 'target', editable: false, applies: 'restart' },
    { key: 'baseBranch', value: 'main', source: 'target', editable: false, applies: 'restart' },
    { key: 'setup', value: [['npm', ['ci']]], source: 'target', editable: false, applies: 'restart' },
    { key: 'checks', value: [['npm', ['test']], ['npm', ['run', 'e2e']]], source: 'target', editable: false, applies: 'restart' },
    { key: 'protectedFiles', value: ['playwright.config.js', 'package.json', 'package-lock.json'], source: 'target', editable: false, applies: 'restart' },
    { key: 'testDirs', value: ['test/', 'e2e/'], source: 'target', editable: false, applies: 'restart' },
    { key: 'setupHosts', value: ['registry.npmjs.org'], source: 'target', editable: false, applies: 'restart' },
    { key: 'env', value: { E2E_PORT: '…', npm_config_cache: '…' }, source: 'target', editable: false, applies: 'restart' },
    { key: 'autoMerge', value: false, source: 'default', editable: false, applies: 'restart' },
    { key: 'webHost', value: 'lan', source: 'local', editable: false, applies: 'restart' },
  ],
  restartNeeded: [],
};

// `days` days of stats ending today, the same on every run: a quiet day every week, the rest varied by a fixed pattern.
function statsFor(days: number, now: number): Stats {
  const DAY = 86_400_000;
  const list = Array.from({ length: days }, (_, i) => {
    const day = new Date(now - (days - 1 - i) * DAY).toISOString().slice(0, 10);
    const quiet = i % 7 === 3;
    const k = (i * 7 + 3) % 5;
    return { day, quiet, k };
  });
  const pullRequestsByDay = list.map(({ day, quiet, k }) => (quiet
    ? { day, merged: 0, open: 0, draft: 0, closedUnmerged: 0 }
    : { day, merged: 1 + (k % 3), open: k === 4 ? 1 : 0, draft: k === 1 ? 1 : 0, closedUnmerged: k === 2 ? 1 : 0 }));
  const costByDay = list.map(({ day, quiet, k }) => ({ day, costUsd: quiet ? 0 : 1.2 + k * 1.15 }));
  const sum = (f: (d: (typeof pullRequestsByDay)[number]) => number) => pullRequestsByDay.reduce((n, d) => n + f(d), 0);
  const merged = sum((d) => d.merged);
  const pullRequests = sum((d) => d.merged + d.open + d.draft + d.closedUnmerged);
  const stopsByCause = [
    { label: 'a check failed', count: Math.ceil(days / 5) }, { label: 'not clear enough', count: Math.ceil(days / 10) },
    { label: 'needs a human', count: Math.ceil(days / 15) }, { label: 'over budget', count: Math.ceil(days / 30) },
  ];
  const weeks = Math.ceil(days / 7);
  const timeByWeek = Array.from({ length: weeks }, (_, i) => {
    const d = new Date(now - (weeks - 1 - i) * 7 * DAY);
    const jan1 = Date.UTC(d.getUTCFullYear(), 0, 1);
    const week = Math.ceil(((d.getTime() - jan1) / DAY + new Date(jan1).getUTCDay() + 1) / 7);
    return { week: `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`, machineMs: (3 + (i % 3)) * 3_600_000,
      waitingMs: (20 + 15 * (i % 3)) * 3_600_000, waitingItems: 2 + (i % 4) };
  });
  return {
    days,
    totals: {
      pullRequests, merged, stops: stopsByCause.reduce((n, s) => n + s.count, 0),
      costUsd: Math.round(costByDay.reduce((n, d) => n + d.costUsd, 0) * 100) / 100, medianToPrMs: 38 * 60_000,
    },
    pullRequestsByDay, stopsByCause, costByDay, rework: { issues: pullRequests, reworked: Math.round(pullRequests / 4) }, timeByWeek,
  };
}

// What waits, as in the prototype: a not-clear stop, a failed check reworked twice, a setup approval and a ready issue;
// and the queue: #420 waits for a free slot, #423 waits for #420.
function inboxAt(now: number): Inbox {
  const ago = (s: number) => new Date(now - s * 1000).toISOString();
  const url = (n: number) => `https://github.com/dennis-brutski/score-pad/issues/${n}`;
  const stopped = (n: number, title: string, over: Partial<Inbox['stopped'][number]>): Inbox['stopped'][number] => ({
    number: n, kind: 'issue', title, url: url(n), body: '', stop: null, answers: [], worktree: null, label: null, at: null,
    stage: 'implement', confidence: null, needs: null, reworks: 0, draft: false, blockers: null, writeup: null,
    detail: 'The label was set by hand.', more: null, ...over,
  });
  return {
    stopped: [
      stopped(401, 'Support three players', {
        // Confidence passed, so the card names what blocked it: a contradiction and a checkable score of 1.
        label: 'not clear enough', at: ago(5 * 3600), stage: 'gate', confidence: 85, needs: 70,
        blockers: { contradictions: ['The title says three players, the body says "up to four".'], wrongClaims: [], low: ['checkable'],
          questions: ['Does the third player get their own column, or do rounds rotate the dealer across three?', 'What happens to games saved with two players?'] },
        stop: '🏭 **Factory stopped (gate).**\n\n'
          + 'This issue is not clear enough to build without guessing (confidence 85 of 100, needs 70; clarity 2 · size 3 · checkable 1).\n\n'
          + 'Contradictions:\n\n- The title says three players, the body says "up to four".\n\n'
          + 'Questions:\n\n- Does the third player get their own column, or do rounds rotate the dealer across three?\n'
          + '- What happens to games saved with two players?\n\n'
          + 'Answer in a comment, then remove the label.',
        detail: 'This issue is not clear enough to build without guessing (confidence 85 of 100, needs 70; clarity 2 · size 3 · checkable 1).',
        more: 'This issue is not clear enough to build without guessing (confidence 85 of 100, needs 70; clarity 2 · size 3 · checkable 1).\n\n'
          + 'Contradictions:\n\n- The title says three players, the body says "up to four".\n\n'
          + 'Questions:\n\n- Does the third player get their own column, or do rounds rotate the dealer across three?\n'
          + '- What happens to games saved with two players?\n\n'
          + 'Answer in a comment, then remove the label.',
      }),
      stopped(398, 'Keep scores after reload', {
        label: 'a check failed', at: ago(3 * 3600), reworks: 2,
        stop: '🏭 **Factory stopped (implement).** `npm run e2e` failed when the factory ran the checks:\n\n✖ scores survive a reload (412 ms)\n  expected "Ann 12" but got ""\n✖ clearing the game removes saved scores (380 ms)\n  localStorage key "score-pad" still present',
        detail: '✖ scores survive a reload (412 ms)\n  expected "Ann 12" but got ""\n✖ clearing the game removes saved scores (380 ms)\n  localStorage key "score-pad" still present',
        more: null,
      }),
    ],
    setup: [{
      ...stopped(407, 'Bump Playwright', {
        label: 'protected files (before setup)', at: ago(6 * 3600), stage: 'implement',
        stop: '🏭 **Factory stopped (implement).** The change touches protected files before setup: package.json, package-lock.json.',
        detail: '🏭 **Factory stopped (implement).** The change touches protected files before setup: package.json, package-lock.json.',
        more: null,
      }),
      sha: SETUP_SHA, files: ['package.json', 'package-lock.json'],
    }],
    ready: [{
      number: 430, title: 'Dark mode', url: url(430), priority: 'high', effort: 'small',
      body: 'Follow the system setting, with a switch in the menu to force light or dark. Scores and the round table must stay readable in both.',
    }],
    backlog: [],
    queued: [
      { number: 420, title: 'Undo the last score entry', url: url(420), stage: 'implement', priority: 'high', effort: 'small', waitsFor: [], slot: 420 },
      { number: 423, title: 'Export a game as CSV', url: url(423), stage: 'implement', priority: null, effort: null, waitsFor: ['#420'], slot: 423 },
    ],
  };
}

export const SETUP_SHA = 'a1b2c3d'.padEnd(40, '0');
// The setup diff of #407: the scripts and the Playwright version in package.json, the lock file's versions.
const SETUP_DIFF = [
  'diff --git a/package.json b/package.json', '--- a/package.json', '+++ b/package.json',
  '@@ -6,7 +6,8 @@ scripts', '   "scripts": {', '     "test": "node --test",', '     "e2e": "playwright test",',
  '+    "postinstall": "playwright install chromium",', '     "lint": "eslint ."', '   },',
  '@@ -18,7 +19,7 @@ devDependencies', '   "devDependencies": {', '-    "@playwright/test": "^1.47.2",', '+    "@playwright/test": "^1.49.1",',
  '     "eslint": "^9.12.0"',
  'diff --git a/package-lock.json b/package-lock.json', '--- a/package-lock.json', '+++ b/package-lock.json',
  '@@ -1204,9 +1204,9 @@ node_modules/@playwright/test',
  ...Array.from({ length: 14 }, (_, i) => (i % 3 === 1
    ? [`-      "version": "1.47.${i}",`, `+      "version": "1.49.${i}",`]
    : ['       "resolved": "https://registry.npmjs.org/playwright-core/-/playwright-core-1.49.1.tgz",'])).flat(),
  '',
].join('\n');

// Two runs of #207 (a stop that asked a question, then the review that opened #208) and one run of #198 (handed to
// auto-merge), timed back from now.
function historyAt(now: number): HistoryIssue[] {
  const ago = (s: number) => now - s * 1000;
  const iso = (ms: number) => new Date(ms).toISOString();
  const usage = { turns: 0, durationMs: 0, costUsd: 0, tokensIn: 0, cachedIn: 0, tokensOut: 0, models: [], denials: 0, reason: undefined };
  type IssueRun = HistoryIssue['runs'][number];
  const session = (name: string, seq: number, at: number, ms: number, output: Record<string, unknown> | null = null) => ({
    name, seq, at, confidence: null, limited: false, output,
    usage: { ...usage, durationMs: ms, turns: 6, tokensIn: 40_000, cachedIn: 30_000, tokensOut: 2_000, costUsd: 0.6 },
  }) as IssueRun['sessions'][number];
  const step = (name: string, at: number, ms: number) => ({ step: name, start: iso(at), ms, ok: true });
  const run = (r: Omit<IssueRun, 'nextAt' | 'limited' | 'waits' | 'text' | 'detail' | 'more'> & Partial<IssueRun>): IssueRun =>
    ({ nextAt: null, limited: false, waits: [], text: null, detail: null, more: null, ...r });
  const pr = (n: number) => `https://github.com/dennis-brutski/score-pad/pull/${n}`;
  return [
    {
      issue: 207, title: 'Sort players by score', pullRequest: { number: 208, url: pr(208), mergedAt: null, mergedBy: null, autoMerged: false },
      runs: [
        run({
          issue: 207, index: 1, startedAt: ago(9000), endedAt: ago(8400), nextAt: ago(5400), stage: 'implement',
          outcome: { kind: 'stopped', label: 'not clear enough', stage: 'implement', questions: ['Sort high to low, or low to high?'] }, usage: { ...usage, costUsd: 0.6 },
          text: '🏭 **Factory stopped (implement).**\n\nThe issue is not clear enough to build.\n\n**Questions**\n\n1. Sort high to low, or low to high?',
          detail: 'The issue is not clear enough to build.',
          more: 'The issue is not clear enough to build.\n\n**Questions**\n\n1. Sort high to low, or low to high?',
          steps: [step('setup', ago(9000), 30_000)], waits: [{ from: ago(8400), to: ago(5400) }],
          sessions: [session('gate', 1, ago(8970), 500_000, {
            confidence: 55, difficulty: 'simple', files: ['src/players.ts'], missing: ['the sort order'], contradictions: [],
            scores: { clarity: 1, size: 3, checkable: 2 }, questions: [{ question: 'Sort high to low, or low to high?', options: ['High to low', 'Low to high'], recommended: 0 }],
          })],
        }),
        run({
          issue: 207, index: 2, startedAt: ago(5400), endedAt: ago(3900), stage: 'review',
          outcome: { kind: 'pull request', url: pr(208) }, usage: { ...usage, costUsd: 1.8, denials: 1 },
          steps: [step('setup', ago(5400), 30_000), step('checks', ago(4100), 180_000)],
          sessions: [session('rework', 1, ago(5370), 1_200_000), session('fix', 2, ago(4000), 90_000)],
        }),
      ],
    },
    {
      issue: 198, title: 'Undo the last round', pullRequest: { number: 199, url: pr(199), mergedAt: iso(ago(86_000)), mergedBy: 'dennis-brutski', autoMerged: true },
      runs: [
        run({
          issue: 198, index: 1, startedAt: ago(90_000), endedAt: ago(88_000), stage: 'implement',
          outcome: { kind: 'pull request', url: pr(199) }, usage: { ...usage, costUsd: 1.1 },
          steps: [step('setup', ago(90_000), 30_000), { ...step('auto-merge', ago(88_100), 1_000), result: 'handed to auto-merge' }],
          sessions: [session('implement', 1, ago(89_900), 1_500_000)],
        }),
      ],
    },
  ];
}

/** The History list of these issues: every run, newest first. */
function historyList(issues: HistoryIssue[]): HistoryItem[] {
  return issues.flatMap(({ title, runs }) => runs.map((run) => {
    const { sessions, steps, waits, ...r } = run;
    void waits; // the list has no waits, as the factory's
    return { ...r, title, sessionCount: sessions.length, stepCount: steps.length };
  })).sort((a, b) => b.startedAt - a.startedAt);
}

const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
};

/** A request the fake API got: `query` is the search part with its `?` ('' for none), `body` null when there was none. */
export type Got = { method: string; path: string; query: string; contentType: string | null; body: unknown };

/** A running fake API: its address, every request it got so far (oldest first), and how to stop it. */
export type FakeApi = { base: string; requests: Got[]; close(): Promise<void> };

type Reply = { status: number; body: unknown } | 'hang';
type Handler = (params: Record<string, string>, body: Record<string, unknown>, query: URLSearchParams) => Reply;

const ok = (body: unknown): Reply => ({ status: 200, body });
const no = (status: number, error: string): Reply => ({ status, body: { error } });

/**
 * Starts the fake factory on a free port of 127.0.0.1.
 * @param options `dist` is the built page; `history: 'hang'` leaves /api/history unanswered, so History stays loading
 * @returns the running server; each one starts from the same data
 */
export async function startFakeApi(options: { dist: string; history?: 'answer' | 'hang' }): Promise<FakeApi> {
  const { dist } = options;
  const requests: Got[] = [];
  const now = Date.now();
  const inbox = inboxAt(now);
  const issues = historyAt(now);
  const settings: Settings = structuredClone(SETTINGS);
  const before = new Map(settings.settings.map((s) => [s.key, s.source]));

  // Each route as the server keys it (CockpitApi), so a path the page gets wrong finds no route here.
  const routes: Record<string, Handler> = {
    'POST /api/runs/:issue/stop': ({ issue }) => {
      const run = stateAt(now).runs.find((r) => r.issue === Number(issue) && r.status === 'running');
      return run ? ok({ stopped: run.issue }) : no(404, `#${issue} is not running`);
    },
    'GET /api/inbox': () => ok(inbox),
    'GET /api/history': () => (options.history === 'hang' ? 'hang' : ok({ runs: historyList(issues) })),
    'GET /api/history/:issue': ({ issue }) => {
      const found = issues.find((i) => i.issue === Number(issue));
      return found ? ok(found) : no(404, `#${issue} has no run logs`);
    },
    'GET /api/stats': (_, __, query) => {
      const days = Number(query.get('days'));
      return ok(statsFor([7, 30, 90].includes(days) ? days : 30, Date.now()));
    },
    'POST /api/items/:n/retry': ({ n }, body) => {
      const i = inbox.stopped.findIndex((s) => s.number === Number(n));
      if (i < 0) return no(409, `#${n} no longer waits`);
      if (body.answer !== undefined && typeof body.answer !== 'string') return no(400, 'answer must be text');
      inbox.stopped.splice(i, 1);
      return ok({ retried: Number(n) });
    },
    'POST /api/issues/:n/approve': ({ n }, body) => {
      const i = inbox.ready.findIndex((r) => r.number === Number(n));
      if (i < 0) return no(409, `#${n} is not ready`);
      if (body.stage !== 'implement' && body.stage !== 'explore') return no(400, 'stage must be implement or explore');
      inbox.ready.splice(i, 1);
      return ok({ approved: Number(n), stage: body.stage });
    },
    'POST /api/issues/:n/backlog': ({ n }, body) => {
      if (typeof body.backlog !== 'boolean') return no(400, 'backlog must be true or false');
      const [from, to] = body.backlog ? [inbox.ready, inbox.backlog] : [inbox.backlog, inbox.ready];
      const i = from.findIndex((r) => r.number === Number(n));
      if (i < 0) return no(409, body.backlog ? `#${n} is not ready` : `#${n} is not in the backlog`);
      to.push(...from.splice(i, 1));
      return ok({ number: Number(n), backlog: body.backlog });
    },
    'GET /api/items/:n/setup-diff': ({ n }) => {
      const item = inbox.setup.find((s) => s.number === Number(n));
      return item ? ok({ sha: item.sha, files: item.files, diff: SETUP_DIFF }) : no(404, `#${n} waits for no setup`);
    },
    'POST /api/items/:n/approve-setup': ({ n }, body) => {
      const i = inbox.setup.findIndex((s) => s.number === Number(n));
      if (i < 0) return no(404, `#${n} waits for no setup`);
      if (body.sha !== inbox.setup[i].sha) return no(409, 'the branch moved');
      inbox.setup.splice(i, 1);
      return ok({ approvedSetup: Number(n), sha: body.sha });
    },
    'GET /api/settings': () => ok(settings),
    'PATCH /api/settings': (_, body) => {
      for (const [key, value] of Object.entries(body)) {
        const s = settings.settings.find((x) => x.key === key);
        if (!s?.editable) return no(400, `${key} cannot be changed here`);
        if (typeof value !== typeof s.fileValue) return no(400, `${key} must be a ${typeof s.fileValue}`);
      }
      for (const [key, value] of Object.entries(body)) {
        const s = settings.settings.find((x) => x.key === key)!;
        s.value = value;
        s.source = 'page';
      }
      return ok(settings);
    },
    'DELETE /api/settings/:key': ({ key }) => {
      const s = settings.settings.find((x) => x.key === key);
      if (!s || s.source !== 'page') return no(404, `the page did not change ${key}`);
      s.value = s.fileValue;
      s.source = before.get(key)!;
      return ok(settings);
    },
    'GET /api/access': () => ok({ local: 'http://127.0.0.1:7777/', home: null, homeLink: null, fingerprint: null }),
  };

  /** The route a request matches, with the values of its `:names`. */
  function match(method: string, path: string): { handler: Handler; params: Record<string, string> } | null {
    for (const [key, handler] of Object.entries(routes)) {
      const [m, pattern] = key.split(' ');
      if (m !== method) continue;
      const names: string[] = [];
      const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, name: string) => { names.push(name); return '([^/]+)'; })}$`);
      const found = re.exec(path);
      if (found) return { handler, params: Object.fromEntries(names.map((name, i) => [name, decodeURIComponent(found[i + 1])])) };
    }
    return null;
  }

  async function api(req: IncomingMessage, res: ServerResponse, url: URL) {
    const method = req.method ?? 'GET';
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const text = Buffer.concat(chunks).toString('utf8');
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    const contentType = req.headers['content-type'] ?? null;
    requests.push({ method, path: url.pathname, query: url.search, contentType, body });

    const route = match(method, url.pathname);
    let reply: Reply;
    if (!route) reply = no(404, `no route ${method} ${url.pathname}`);
    // As the factory does: a write that is not JSON is refused, and an empty body reads as {}.
    else if (method !== 'GET' && (contentType ?? '').split(';')[0].trim().toLowerCase() !== 'application/json') {
      reply = no(400, 'send the body as application/json');
    } else if (method !== 'GET' && text && (typeof body !== 'object' || body === null || Array.isArray(body))) {
      reply = no(400, 'the body is not a JSON object');
    } else reply = route.handler(route.params, (body ?? {}) as Record<string, unknown>, url.searchParams);
    if (reply === 'hang') return;
    res.writeHead(reply.status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(reply.body));
  }

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/api/events') {
      requests.push({ method: req.method ?? 'GET', path: url.pathname, query: url.search, contentType: null, body: null });
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      res.write(`event: state\ndata: ${JSON.stringify(stateAt(Date.now()))}\n\n`);
      return; // kept open, as the factory does
    }
    if (url.pathname.startsWith('/api/')) {
      void api(req, res, url);
      return;
    }
    const file = join(dist, url.pathname);
    const found = file.startsWith(dist) && existsSync(file) && statSync(file).isFile() ? file : join(dist, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[extname(found)] ?? 'application/octet-stream' });
    createReadStream(found).pipe(res);
  });

  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return {
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    requests,
    close: () => new Promise<void>((done) => {
      server.close(() => done());
      server.closeAllConnections();
    }),
  };
}
