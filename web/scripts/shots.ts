// `npm run shots`: screenshots of the built page and of Claude Design's prototype, at the sizes and themes the owner
// checks, for the review to compare (AGENTS.md, Look check). The page gets a fixed live state from a fake /api/events,
// and the idle limit from a fake /api/settings.
import { createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import type { CockpitState, Run, Settings } from '../src/types';

const WEB = resolve(import.meta.dirname, '..');
const DIST = join(WEB, 'dist');
const OUT = join(WEB, 'shots');
const PROTOTYPE = pathToFileURL(resolve(WEB, '../docs/prototype/cockpit.html')).href;
const SIZES = [[390, 844], [1440, 900], [2560, 1440], [3840, 2160]] as const;
const THEMES = ['light', 'dark'] as const;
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

// The built page, any other path its index (the router's history mode), and the live stream.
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
      await page.goto(base, { waitUntil: 'load' }); // never 'networkidle': the live stream stays open
      // A build or connect error leaves #app empty: stop instead of saving a blank page.
      await page.waitForFunction(() => (document.querySelector('#app')?.children.length ?? 0) > 0, null, { timeout: 10_000 });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: join(OUT, `page-${width}-${theme}.png`) });
      await page.goto(PROTOTYPE, { waitUntil: 'load' });
      await page.screenshot({ path: join(OUT, `prototype-${width}-${theme}.png`) });
      await context.close();
    }
  }
  console.log(`${SIZES.length * THEMES.length * 2} screenshots in web/shots/`);
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
