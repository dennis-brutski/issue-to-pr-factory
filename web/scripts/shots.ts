// `npm run shots`: screenshots of the built page and of Claude Design's prototype, at the sizes and themes the owner
// checks, for the review to compare (AGENTS.md, Look check). The page gets a fixed live state from a fake /api/events,
// the idle limit from a fake /api/settings, fixed stats from a fake /api/stats and a fixed inbox from a fake /api/inbox
// (with its setup diff); Live, Stats and the inbox are shot, each beside the prototype's own screen. History is shot
// while it loads, against an /api/history that never answers, beside the prototype with Data → First load clicked.
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import type { CockpitState, Inbox, Run, Settings, Stats } from '../src/types';

const WEB = resolve(import.meta.dirname, '..');
const DIST = join(WEB, 'dist');
const OUT = join(WEB, 'shots');
const PROTOTYPE = pathToFileURL(resolve(WEB, '../docs/prototype/cockpit.html')).href;
const SIZES = [[390, 844], [1440, 900], [2560, 1440], [3840, 2160]] as const;
const THEMES = ['light', 'dark'] as const;
// Each screen shot of the page and of the prototype, and what shows once the page has its data. Live keeps its old
// file names and waits for the inbox's cards (on a desk, where Live has no inbox, for the nav's badge); at 3200 px and
// up it waits for the last 30 days too, so the look check can compare them. The inbox waits for its setup diff.
const liveReady = (width: number) => [
  width < 640 || width >= 2000 ? '[aria-label="Waits for you"] .ic' : '.badge',
  ...(width >= 3200 ? ['[aria-label="Last 30 days"] .tile'] : []),
];
// A screen whose prototype needs a demo control clicked first names it in `click`: the prototype opens on Settings,
// where the controls are, clicks it, then goes to the screen.
type Screen = { path: string; hash: string; suffix: string; ready: (width: number) => string[]; click?: string };
const SCREENS: Screen[] = [
  { path: '/', hash: '', suffix: '', ready: liveReady },
  { path: '/#/stats', hash: '#/stats', suffix: '-stats', ready: () => ['.tile'] },
  { path: '/#/inbox', hash: '#/inbox', suffix: '-inbox', ready: () => ['.ic .df-b'] },
  {
    path: '/#/history', hash: '#/history', suffix: '-history-loading', ready: () => ['[aria-busy="true"] .sk'],
    click: '[data-act="fetch"][data-v="loading"]',
  },
];
const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
};

// Two running runs (one in its second round after failed checks), one ended run and a warning, timed back from now.
function stateAt(now: number): CockpitState {
  const ago = (s: number) => now - s * 1000;
  const run = (r: Partial<Run> & Pick<Run, 'issue' | 'stage' | 'title' | 'status' | 'startedAt'>): Run => ({
    session: null, step: null, lastStepAt: null, endedAt: null, end: null, costUsd: 0, tokensIn: 0, cachedIn: 0, tokensOut: 0,
    denials: 0, sessions: 0, steps: [], activity: [], ...r,
  });
  return {
    repo: 'dennis-brutski/score-pad', phase: 'running', poll: null,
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

// The idle limit for "Since last step".
const SETTINGS: Settings = {
  settings: [{ key: 'sessionIdleMin', value: 25, source: 'default', editable: true, applies: 'now', fileValue: 25 }],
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
    return { week: `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`, machineMs: (3 + (i % 3)) * 3_600_000, waitingMs: (1 + (i % 2)) * 2_700_000 };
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

// What waits, as in the prototype: a not-clear stop, a failed check reworked twice, a setup approval and a ready issue.
function inboxAt(now: number): Inbox {
  const ago = (s: number) => new Date(now - s * 1000).toISOString();
  const url = (n: number) => `https://github.com/dennis-brutski/score-pad/issues/${n}`;
  const stopped = (n: number, title: string, over: Partial<Inbox['stopped'][number]>): Inbox['stopped'][number] => ({
    number: n, kind: 'issue', title, url: url(n), body: '', stop: null, answers: [], worktree: null, label: null, at: null,
    stage: 'implement', confidence: null, needs: null, reworks: 0, draft: false, blockers: null, ...over,
  });
  return {
    stopped: [
      stopped(401, 'Support three players', {
        // Confidence passed, so the card names what blocked it: a contradiction and a checkable score of 1.
        label: 'not clear enough', at: ago(5 * 3600), stage: 'gate', confidence: 85, needs: 70,
        blockers: { contradictions: ['The title says three players, the body says "up to four".'], wrongClaims: [], low: ['checkable'], questions: 2 },
        stop: '🏭 **Factory stopped (gate).**\n\n'
          + 'This issue is not clear enough to build without guessing (confidence 85 of 100, needs 70; clarity 2 · size 3 · checkable 1).\n\n'
          + 'Contradictions:\n\n- The title says three players, the body says "up to four".\n\n'
          + 'Questions:\n\n- Does the third player get their own column, or do rounds rotate the dealer across three?\n'
          + '- What happens to games saved with two players?\n\n'
          + 'Answer in a comment, then remove the label.',
      }),
      stopped(398, 'Keep scores after reload', {
        label: 'a check failed', at: ago(3 * 3600), reworks: 2,
        stop: '🏭 **Factory stopped (implement).** `npm run e2e` failed when the factory ran the checks:\n\n✖ scores survive a reload (412 ms)\n  expected "Ann 12" but got ""\n✖ clearing the game removes saved scores (380 ms)\n  localStorage key "score-pad" still present',
      }),
    ],
    setup: [{
      ...stopped(407, 'Bump Playwright', {
        label: 'protected files (before setup)', at: ago(6 * 3600), stage: 'implement',
        stop: '🏭 **Factory stopped (implement).** The change touches protected files before setup: package.json, package-lock.json.',
      }),
      sha: SETUP_SHA, files: ['package.json', 'package-lock.json'],
    }],
    ready: [{
      number: 430, title: 'Dark mode', url: url(430), priority: 'high', effort: 'small',
      body: 'Follow the system setting, with a switch in the menu to force light or dark. Scores and the round table must stay readable in both.',
    }],
  };
}

const SETUP_SHA = 'a1b2c3d'.padEnd(40, '0');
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

/** Sends `body` as JSON. */
function json(res: ServerResponse, body: unknown) {
  res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

// The built page, any other path its index (the router's history mode), the live stream, the stats and the inbox.
const server = createServer((req, res) => {
  const path = new URL(req.url ?? '/', 'http://x').pathname;
  if (path === '/api/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    res.write(`event: state\ndata: ${JSON.stringify(stateAt(Date.now()))}\n\n`);
    return; // kept open, as the factory does
  }
  if (path === '/api/settings') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(SETTINGS));
    return;
  }
  if (path === '/api/stats') {
    const days = Number(new URL(req.url ?? '/', 'http://x').searchParams.get('days'));
    json(res, statsFor([7, 30, 90].includes(days) ? days : 30, Date.now()));
    return;
  }
  if (path === '/api/inbox') {
    json(res, inboxAt(Date.now()));
    return;
  }
  if (path === '/api/history') return; // never answers, so History stays loading
  if (path === '/api/items/407/setup-diff') {
    json(res, { sha: SETUP_SHA, files: ['package.json', 'package-lock.json'], diff: SETUP_DIFF });
    return;
  }
  const file = join(DIST, path);
  const found = file.startsWith(DIST) && existsSync(file) && statSync(file).isFile() ? file : join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[extname(found)] ?? 'application/octet-stream' });
  createReadStream(found).pipe(res);
});

await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
// Chromium cannot nest its own sandbox inside the factory's agent sandbox.
const browser = await chromium.launch({ args: process.env.PW_CHROMIUM_NO_SANDBOX ? ['--no-sandbox'] : [] });
try {
  mkdirSync(OUT, { recursive: true });
  for (const [width, height] of SIZES) {
    for (const theme of THEMES) {
      const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme });
      const page = await context.newPage();
      for (const screen of SCREENS) {
        await page.goto(base + screen.path, { waitUntil: 'load' }); // never 'networkidle': the live stream stays open
        // A build or connect error leaves #app empty: stop instead of saving a blank page.
        await page.waitForFunction(() => (document.querySelector('#app')?.children.length ?? 0) > 0, null, { timeout: 10_000 });
        for (const ready of screen.ready(width)) await page.waitForSelector(ready, { timeout: 10_000 });
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: join(OUT, `page${screen.suffix}-${width}-${theme}.png`) });
        if (screen.click) {
          await page.goto(`${PROTOTYPE}#/settings`, { waitUntil: 'load' });
          await page.locator(screen.click).click();
          await page.evaluate((hash) => { location.hash = hash; }, screen.hash);
          for (const ready of screen.ready(width)) await page.waitForSelector(ready, { timeout: 10_000 });
        } else {
          await page.goto(PROTOTYPE + screen.hash, { waitUntil: 'load' });
        }
        await page.screenshot({ path: join(OUT, `prototype${screen.suffix}-${width}-${theme}.png`) });
      }
      await context.close();
    }
  }
  console.log(`${SIZES.length * THEMES.length * SCREENS.length * 2} screenshots in web/shots/`);
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
