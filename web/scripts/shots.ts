// `npm run shots`: screenshots of the built page and of Claude Design's prototype, at the sizes and themes the owner
// checks, for the review to compare (AGENTS.md, Look check). The page gets its fixed live state, settings, stats and
// inbox (with its setup diff) from the fake API (scripts/fake-api.ts); Live, Stats and the inbox are shot, each beside
// the prototype's own screen. History is shot while it loads, against an /api/history that never answers, beside the
// prototype with Data → First load clicked; one run's page is shot too, against a fake whose history answers: the page
// finds the run's target in the history list.
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

// Node runs this file as it is, and tsc refuses a '.ts' import path here: the module is loaded by its URL, typed by name.
const { startFakeApi } = (await import(new URL('./fake-api.ts', import.meta.url).href)) as typeof import('./fake-api');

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
// A screen shot while /api/history never answers says `hang`.
type Screen = { path: string; hash: string; suffix: string; ready: (width: number) => string[]; click?: string; hang?: true };
const SCREENS: Screen[] = [
  { path: '/', hash: '', suffix: '', ready: liveReady },
  { path: '/#/stats', hash: '#/stats', suffix: '-stats', ready: () => ['.tile'] },
  { path: '/#/inbox', hash: '#/inbox', suffix: '-inbox', ready: () => ['.ic .df-b'] },
  {
    path: '/#/history', hash: '#/history', suffix: '-history-loading', ready: () => ['[aria-busy="true"] .sk'],
    click: '[data-act="fetch"][data-v="loading"]', hang: true,
  },
  // One run's page, with its outcome card's auto-merge line, beside the prototype's run of #409 that auto-merged.
  { path: '/#/history/198', hash: '#/history/409', suffix: '-history-run', ready: () => ['[data-auto-merge]'] },
  // The Repos page: the fake factory serves one target, the prototype four.
  { path: '/#/repos', hash: '#/repos', suffix: '-repos', ready: () => ['[data-target]'] },
];
const hanging = await startFakeApi({ dist: DIST, history: 'hang' });
const answering = await startFakeApi({ dist: DIST });
// Chromium cannot nest its own sandbox inside the factory's agent sandbox.
const browser = await chromium.launch({ args: process.env.PW_CHROMIUM_NO_SANDBOX ? ['--no-sandbox'] : [] });
try {
  mkdirSync(OUT, { recursive: true });
  for (const [width, height] of SIZES) {
    for (const theme of THEMES) {
      const context = await browser.newContext({ viewport: { width, height }, colorScheme: theme });
      const page = await context.newPage();
      for (const screen of SCREENS) {
        await page.goto((screen.hang ? hanging : answering).base + screen.path, { waitUntil: 'load' }); // never 'networkidle': the live stream stays open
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
  await hanging.close();
  await answering.close();
}
