// `npm run e2e`: the built page in Chromium against the fake API (scripts/fake-api.ts), which runs the factory's
// own web server, going through what the owner does. Each flow checks the requests the page sent, as the browser recorded
// them (method, path, body, content type), and what it shows after, so a wrong route, method or body fails here even where the unit tests mock the API.
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { after, afterEach, before, beforeEach, test } from 'node:test';
import { type Browser, chromium, type Page, type Request } from 'playwright';

// Node runs this file as it is, and tsc refuses a '.ts' import path here: the module is loaded by its URL, typed by name.
const { SETUP_SHA, startFakeApi } = (await import(new URL('./fake-api.ts', import.meta.url).href)) as typeof import('./fake-api');
const { logIn } = (await import(new URL('./ready.ts', import.meta.url).href)) as typeof import('./ready');
type FakeApi = Awaited<ReturnType<typeof startFakeApi>>;

const DIST = join(resolve(import.meta.dirname, '..'), 'dist');
const JSON_TYPE = 'application/json';
const WAIT = { timeout: 10_000 };

let browser: Browser;
let api: FakeApi;
let page: Page;

/** A request the page sent to the API: `query` is the search part with its `?` ('' for none), `body` null when there was none. */
type Sent = { method: string; path: string; query: string; contentType: string | null; body: unknown };
/** Every API request the pages of this test's context sent, oldest first. */
let sent: Sent[];

function record(request: Request) {
  const url = new URL(request.url());
  if (!url.pathname.startsWith('/api/')) return;
  const text = request.postData();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  sent.push({ method: request.method(), path: url.pathname, query: url.search, contentType: request.headers()['content-type'] ?? null, body });
}

before(async () => {
  // Chromium cannot nest its own sandbox inside the factory's agent sandbox.
  browser = await chromium.launch({ args: process.env.PW_CHROMIUM_NO_SANDBOX ? ['--no-sandbox'] : [] });
});
after(() => browser.close());

beforeEach(async () => {
  api = await startFakeApi({ dist: DIST });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  sent = [];
  context.on('request', record);
  await logIn(context, api.link);
  page = await context.newPage();
});
afterEach(async () => {
  await page.context().close();
  await api.close();
});

/** Opens a screen of the page, never waiting for the network to idle: the live stream stays open. */
async function open(hash: string) {
  await page.goto(`${api.base}/${hash}`, { waitUntil: 'load' });
}

/** The writes the page sent, in order, without the reads. */
const writes = () => sent.filter((r) => r.method !== 'GET').map(({ method, path, body, contentType }) => ({ method, path, body, contentType }));
/** The paths of the reads the page sent, with their query. */
const reads = () => sent.filter((r) => r.method === 'GET').map((r) => r.path + r.query);

const toast = (text: string) => page.locator('.toast', { hasText: text }).waitFor(WAIT);
const card = (label: string) => page.locator(`article[aria-label="${label}"]`);
const nav = (label: string) => page.locator('.nav a', { hasText: label });

test('the nav reaches Live, Inbox, History, Stats and Settings, and each shows its data', async () => {
  await open('#/live');
  await page.locator('h1', { hasText: 'Keep the scores when the page reloads' }).waitFor(WAIT);

  await nav('Inbox').click();
  await card('#401 stopped').waitFor(WAIT);
  assert.equal(await page.locator('article.ic').count(), 4);

  await nav('History').click();
  await page.locator('tbody tr', { hasText: 'Sort players by score' }).first().waitFor(WAIT);
  // #207's two runs, #198's, and one for each of the 77 past issues behind Stats.
  assert.equal(await page.locator('tbody tr').count(), 80);

  await nav('Stats').click();
  await page.locator('.tile').first().waitFor(WAIT);
  assert.match(await page.locator('h1').textContent() ?? '', /Stats/);

  await nav('Settings').click();
  await page.locator('#set-sessionIdleMin').waitFor(WAIT);
  assert.equal(await page.locator('#set-sessionIdleMin').inputValue(), '25');
  await page.getByText('http://127.0.0.1:7777/').first().waitFor(WAIT);

  const got = reads();
  for (const path of ['/api/inbox', '/api/history', '/api/stats?days=30', '/api/settings', '/api/access']) {
    assert.ok(got.includes(path), `the page should read ${path}; it read ${got.join(', ')}`);
  }
  assert.deepEqual(writes(), []);
});

test('the link logs the browser in: it lands on the page without the token, and an action works', async () => {
  await page.context().clearCookies();
  assert.equal((await page.goto(api.base))?.status(), 401, 'without the link the page should be refused');
  await page.goto(api.link, { waitUntil: 'load' });
  await page.locator('h1', { hasText: 'Keep the scores when the page reloads' }).waitFor(WAIT);
  const { origin, pathname, search } = new URL(page.url());
  assert.deepEqual([origin, pathname, search], [api.base, '/', '']);
  assert.ok(!page.url().includes(new URL(api.link).searchParams.get('t') as string), 'the address should not hold the token');

  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await page.locator('[data-confirm]').click();
  await toast('#214 stopped');
  assert.deepEqual(writes(), [{ method: 'POST', path: '/api/runs/score-pad/214/stop', body: null, contentType: JSON_TYPE }]);
});

test('stopping a running run posts to its stop route as JSON, with no body', async () => {
  await open('#/live');
  await page.locator('h1', { hasText: 'Keep the scores when the page reloads' }).waitFor(WAIT);
  await page.getByRole('button', { name: 'Stop', exact: true }).click();
  await page.locator('[data-confirm]').click();
  await toast('#214 stopped');
  assert.deepEqual(writes(), [{ method: 'POST', path: '/api/runs/score-pad/214/stop', body: null, contentType: JSON_TYPE }]);
});

test('an answer to a stopped item is posted with its retry, and the item leaves the inbox', async () => {
  await open('#/inbox');
  await card('#401 stopped').locator('[data-answer]').click();
  await page.locator('#ans-401').fill('Three, with a column each.');
  await page.locator('[data-post]').click();
  await toast('Answer posted on #401 · retry queued');
  await card('#401 stopped').waitFor({ state: 'detached', ...WAIT });
  assert.deepEqual(writes(), [
    { method: 'POST', path: '/api/items/score-pad/401/retry', body: { answer: 'Three, with a column each.' }, contentType: JSON_TYPE },
  ]);
});

test('a plain retry of a stopped item sends an empty JSON body, and the item leaves the inbox', async () => {
  await open('#/inbox');
  await card('#398 stopped').locator('[data-retry]').click();
  await toast('#398 retry queued');
  await card('#398 stopped').waitFor({ state: 'detached', ...WAIT });
  assert.deepEqual(writes(), [{ method: 'POST', path: '/api/items/score-pad/398/retry', body: {}, contentType: JSON_TYPE }]);
});

test('approving a ready issue for implement posts the stage, and the issue leaves the inbox', async () => {
  await open('#/inbox');
  await card('#430 ready').locator('[data-implement]').click();
  await toast('#430 labelled agent:implement');
  await card('#430 ready').waitFor({ state: 'detached', ...WAIT });
  assert.deepEqual(writes(), [{ method: 'POST', path: '/api/issues/score-pad/430/approve', body: { stage: 'implement' }, contentType: JSON_TYPE }]);
});

test('approving setup once its diff is read posts the commit, and the item leaves the inbox', async () => {
  await open('#/inbox');
  const setup = card('#407 setup approval');
  await setup.locator('.df-b').first().waitFor(WAIT);
  assert.ok(reads().includes('/api/items/score-pad/407/setup-diff'));
  assert.equal(await setup.locator('[data-approve]').isDisabled(), true);
  // The owner reads each file's diff to its end: the first is open, the second opens on a click.
  const readToEnd = (file: string) => setup.locator(`[aria-label="${file} diff"]`).evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await readToEnd('package.json');
  await setup.locator('.df-h', { hasText: 'package-lock.json' }).click();
  await readToEnd('package-lock.json');
  await setup.locator('[data-approve]:not([disabled])').click(WAIT);
  await toast(`Setup approved for ${SETUP_SHA.slice(0, 7)} · runs on the next poll`);
  await setup.waitFor({ state: 'detached', ...WAIT });
  assert.deepEqual(writes(), [
    { method: 'POST', path: '/api/items/score-pad/407/approve-setup', body: { sha: SETUP_SHA }, contentType: JSON_TYPE },
  ]);
});

test('a changed setting is sent as a JSON patch, and its reset deletes the change', async () => {
  await open('#/settings');
  const field = page.locator('#set-sessionIdleMin');
  await field.waitFor(WAIT);
  await field.fill('40');
  await field.blur();
  const reset = page.getByRole('button', { name: 'reset' });
  await reset.waitFor(WAIT);
  assert.equal(await page.locator('.srow .chip', { hasText: 'page' }).count(), 1);

  await reset.click();
  await reset.waitFor({ state: 'detached', ...WAIT });
  assert.equal(await field.inputValue(), '25');
  assert.deepEqual(writes(), [
    { method: 'PATCH', path: '/api/settings', body: { sessionIdleMin: 40 }, contentType: JSON_TYPE },
    { method: 'DELETE', path: '/api/settings/sessionIdleMin', body: null, contentType: JSON_TYPE },
  ]);
});

test('a History run opens from the list, and the page switches between its runs', async () => {
  await open('#/history');
  await page.locator('tbody tr', { hasText: 'Sort players by score' }).first().locator('a').click();
  await page.locator('.crumb', { hasText: '#207 review' }).waitFor(WAIT);
  assert.match(page.url(), /#\/history\/score-pad\/207\?run=2$/);
  assert.equal((await page.locator('h1').textContent())?.trim(), 'Sort players by score');
  assert.ok(reads().includes('/api/history/score-pad/207'));

  await page.locator('[data-runs] a', { hasText: 'run 1' }).click();
  await page.locator('.crumb', { hasText: '#207 implement' }).waitFor(WAIT);
  assert.equal(await page.locator('[data-runs] a[aria-current="page"]').textContent().then((t) => t?.trim()), 'run 1');
  assert.match(await page.locator('[data-outcome]').textContent() ?? '', /stopped/);
  assert.deepEqual(writes(), []);
});

// One run on a desk, the run cards, and a phone's run page: the activity there, and what sits under the step area.
for (const [width, hash, below] of [[1440, '#/live', '.bottom'], [2560, '#/live', '.rc .uline'], [390, '#/run/214', 'details.act']] as const) {
  test(`every step in the activity is one line, cut with an ellipsis, at ${width}px`, async () => {
    await page.setViewportSize({ width, height: 900 });
    await open(hash);
    await page.locator('.fr-arg').first().waitFor(WAIT);
    assert.equal(await page.locator('.fr-tool[aria-label="thinking"]').first().count(), 1, 'a thinking step should show');
    const row = await page.locator('.fr-arg', { has: page.locator('.fr-cmd') }).first().evaluate((el, text) => {
      const before = el.getBoundingClientRect().height;
      (el.querySelector('.fr-cmd') as HTMLElement).textContent = text;
      return { before, after: el.getBoundingClientRect().height, scroll: el.scrollWidth, client: el.clientWidth, overflow: getComputedStyle(el).textOverflow };
    }, `cd ..; bash tool/check.sh test app/test/${'a_long_name_'.repeat(12)}test.dart`);
    assert.equal(row.after, row.before, `the row should stay one line: ${JSON.stringify(row)}`);
    assert.ok(row.scroll > row.client && row.overflow === 'ellipsis', `the row should be cut with an ellipsis: ${JSON.stringify(row)}`);
  });

  test(`what sits under the step area keeps its place while steps of 1 and 60 lines arrive, at ${width}px`, async () => {
    await page.setViewportSize({ width, height: 900 });
    await open(hash);
    const area = page.locator('.sa').first();
    await area.getByText('Write the score storage').first().waitFor(WAIT);
    const place = async () => {
      const [a, b] = await Promise.all([area.boundingBox(), page.locator(below).first().boundingBox()]);
      assert.ok(a && b);
      return { area: a.height, below: b.y };
    };
    const before = await place();
    api.addStep(214, '⚙ npm test');
    await area.locator('.code li', { hasText: /^npm test$/ }).waitFor(WAIT);
    assert.deepEqual(await place(), before, 'a 1-line step should move nothing');
    api.addStep(214, `⚙ # Write the usage model\n${Array.from({ length: 60 }, (_, i) => `echo line ${i + 1}`).join('\n')}`);
    await area.getByText('Write the usage model').first().waitFor(WAIT);
    assert.equal(await area.locator('.code li').count(), 60);
    assert.deepEqual(await place(), before, 'a 60-line step should move nothing');
  });

  test(`a 200-character line scrolls inside the step area, not the page, at ${width}px`, async () => {
    await page.setViewportSize({ width, height: 900 });
    await open(hash);
    const area = page.locator('.sa').first();
    await area.getByText('Write the score storage').first().waitFor(WAIT);
    api.addStep(214, `⚙ node --test ${'a'.repeat(186)}`);
    await area.locator('.code li', { hasText: 'node --test' }).waitFor(WAIT);
    const box = await area.locator('.code').evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
      const sa = el.closest('.sa') as HTMLElement;
      return {
        scroll: el.scrollWidth, client: el.clientWidth, left: el.scrollLeft, area: sa.getBoundingClientRect().right,
        parent: (sa.parentElement as HTMLElement).getBoundingClientRect().right, page: document.documentElement.scrollWidth, view: innerWidth,
      };
    });
    assert.ok(box.scroll > box.client && box.left > 0, `the line should scroll inside the area: ${JSON.stringify(box)}`);
    assert.ok(box.area <= box.parent + 1, `the area should stay inside its box: ${JSON.stringify(box)}`);
    assert.ok(box.page <= box.view, `the page should not scroll sideways: ${JSON.stringify(box)}`);
  });
}

// A factory step on a desk, the run cards and a phone's run page: what runs now, its newest output, and the usual time in the bar.
for (const [width, hash, below] of [[1440, '#/run/219', '.bottom'], [2560, '#/live', '.rc .uline'], [390, '#/run/219', 'details.act']] as const) {
  test(`check output moves nothing, shows whole lines only and never widens the page, and the bar fits, at ${width}px`, async () => {
    const fake = await startFakeApi({ dist: DIST, scene: 'longer' });
    try {
      await logIn(page.context(), fake.link);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${fake.base}/${hash}`);
      const area = page.locator('.sa', { has: page.locator('[data-running]') });
      await area.getByText('No output yet.').waitFor(WAIT);
      const place = async () => {
        const [a, b] = await Promise.all([area.boundingBox(), page.locator(below).last().boundingBox()]);
        assert.ok(a && b);
        return { area: [a.width, a.height], below: [b.y, b.width] };
      };
      const before = await place();
      for (let i = 1; i <= 25; i++) fake.addOutput(219, `${i} ${'long '.repeat(38)}`);
      await area.locator('[data-output] li', { hasText: /^25 / }).waitFor(WAIT);
      assert.deepEqual(await place(), before);
      const box = await area.locator('[data-output]').evaluate((el) => {
        const line = el.lastElementChild as HTMLElement;
        const bar = (el.closest('.sa') as HTMLElement).previousElementSibling as HTMLElement;
        return { lines: el.getBoundingClientRect().height / line.getBoundingClientRect().height, newest: el.getBoundingClientRect().bottom - line.getBoundingClientRect().bottom,
          bar: bar.scrollWidth - bar.clientWidth, page: document.documentElement.scrollWidth - innerWidth };
      });
      assert.ok(box.lines >= 2 && Math.abs(box.lines - Math.round(box.lines)) < 0.05 && Math.abs(box.newest) < 1, `whole lines, the newest last: ${JSON.stringify(box)}`);
      assert.ok(box.bar <= 0 && box.page <= 0, `nothing should be wider than its box: ${JSON.stringify(box)}`);
    } finally {
      await fake.close();
    }
  });
}

// Past the usual time the bar says more: only a narrow one gives up its chip for that.
for (const [width, chip] of [[390, false], [1440, false], [2560, true], [3840, true]] as const) {
  test(`past the usual time the bar ${chip ? 'keeps' : 'drops'} its factory chip at ${width}px`, async () => {
    const fake = await startFakeApi({ dist: DIST, scene: 'longer' });
    try {
      await logIn(page.context(), fake.link);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${fake.base}/#/run/219`);
      const bar = page.locator('.now', { has: page.locator('[data-usual]', { hasText: 'longer than usual' }) });
      await bar.waitFor(WAIT);
      assert.equal(await bar.locator('.chip').isVisible(), chip);
      assert.ok(await bar.evaluate((el) => el.scrollWidth <= el.clientWidth), 'the bar should fit');
    } finally {
      await fake.close();
    }
  });
}

test('a click on an older activity row keeps the step area on it, and Back to now follows again, at 1440px', async () => {
  await open('#/live');
  const area = page.locator('.readout .sa');
  await area.getByText('Write the score storage').first().waitFor(WAIT);
  await page.locator('.bottom .fr', { hasText: 'Run the storage tests' }).click();
  await area.locator('[data-title]', { hasText: 'Run the storage tests' }).waitFor(WAIT);
  api.addStep(214, '⚙ npm test');
  await area.getByText('2 newer steps').waitFor(WAIT);
  assert.equal(await area.locator('[data-title]').textContent().then((t) => t?.trim()), 'Run the storage tests');
  await area.getByRole('button', { name: 'Back to now' }).click();
  await area.getByText('Following now').waitFor(WAIT);
  assert.equal(await area.locator('[data-title]').textContent().then((t) => t?.trim()), 'npm test');
});

// The longest command the factory sends is 1,000 characters; the compact phone card shows at most 2 lines of it.
test('a 1,000-character command shows at most 2 lines on Live at 390px', async () => {
  await page.setViewportSize({ width: 390, height: 900 });
  await open('#/live');
  const command = '.pcard .cmd';
  await page.locator(command).first().waitFor(WAIT);
  const box = await page.locator(command).first().evaluate((el) => {
    el.textContent = 'node --test a.mjs '.repeat(60).slice(0, 1000);
    return { height: el.getBoundingClientRect().height, line: parseFloat(getComputedStyle(el).lineHeight), scroll: el.scrollWidth, client: el.clientWidth };
  });
  assert.ok(Math.abs(box.height - 2 * box.line) <= 1, `${command} should be 2 lines tall: ${JSON.stringify(box)}`);
  assert.ok(box.scroll <= box.client, `${command} should wrap: ${JSON.stringify(box)}`);
});

/** The running pipeline node's ring and its pulsing dot on Live, in the normal or the compact size. */
const runningNode = (compact: boolean) => page.locator(`.nd.st-running${compact ? '.compact' : ':not(.compact)'}`).first();

for (const [width, compact] of [[1440, false], [2560, true], [3840, true]] as const) {
  test(`the running ${compact ? 'compact' : 'normal'} node's dot fills its ring's inner box at ${width}px`, async () => {
    await page.setViewportSize({ width, height: 900 });
    await open('#/live');
    const node = runningNode(compact);
    await node.locator('.live').waitFor(WAIT);
    const { ring, dot } = await node.evaluate((nd) => {
      const shape = nd.querySelector('.shape') as HTMLElement;
      const r = shape.getBoundingClientRect();
      const s = getComputedStyle(shape);
      const [top, right, bottom, left] = [s.borderTopWidth, s.borderRightWidth, s.borderBottomWidth, s.borderLeftWidth].map(parseFloat);
      const d = (nd.querySelector('.live') as Element).getBoundingClientRect();
      return {
        ring: { x: r.x + left, y: r.y + top, width: r.width - left - right, height: r.height - top - bottom },
        dot: { x: d.x, y: d.y, width: d.width, height: d.height },
      };
    });
    for (const key of ['x', 'y', 'width', 'height'] as const) {
      assert.ok(Math.abs(dot[key] - ring[key]) < 0.01, `dot ${key} ${dot[key]} should be the ring's inner ${key} ${ring[key]}`);
    }
  });
}

test('the running node\'s dot is drawn in the centre of its ring at 1440px', async () => {
  await open('#/live');
  const node = runningNode(false);
  await node.locator('.live').waitFor(WAIT);
  const box = await node.locator('.shape').boundingBox();
  assert.ok(box);
  const clip = { x: Math.floor(box.x) - 2, y: Math.floor(box.y) - 2, width: Math.ceil(box.width) + 4, height: Math.ceil(box.height) + 4 };
  const shot = async () => (await page.screenshot({ clip, animations: 'disabled' })).toString('base64');
  const style = (css: string) => node.evaluate((nd, text) => {
    let tag = document.getElementById('e2e-centre');
    if (!tag) { tag = document.createElement('style'); tag.id = 'e2e-centre'; document.head.append(tag); }
    tag.textContent = text;
  }, css);
  // The dot's pixels are what hiding it changes; the ring's are what clearing the border colour changes.
  await style('.nd.st-running .shape{box-shadow:none!important}');
  const full = await shot();
  await style('.nd.st-running .shape{box-shadow:none!important}.nd.st-running .live{visibility:hidden}');
  const noDot = await shot();
  await style('.nd.st-running .shape{box-shadow:none!important;border-color:transparent!important}.nd.st-running .live{visibility:hidden}');
  const noRing = await shot();
  const centres = await page.evaluate(async (pngs) => {
    const pixels = async (png: string) => {
      const img = new Image();
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
      ctx.drawImage(img, 0, 0);
      return ctx.getImageData(0, 0, img.width, img.height);
    };
    const [a, b, c] = await Promise.all(pngs.map(pixels));
    const centre = (p: ImageData, q: ImageData) => {
      let sum = 0, sx = 0, sy = 0;
      for (let i = 0; i < p.data.length; i += 4) {
        const w = Math.abs(p.data[i] - q.data[i]) + Math.abs(p.data[i + 1] - q.data[i + 1]) + Math.abs(p.data[i + 2] - q.data[i + 2]);
        const px = (i / 4) % p.width, py = Math.floor(i / 4 / p.width);
        sum += w; sx += w * (px + 0.5); sy += w * (py + 0.5);
      }
      return { x: sx / sum, y: sy / sum, sum };
    };
    return { dot: centre(a, b), ring: centre(b, c) };
  }, [full, noDot, noRing]);
  assert.ok(centres.dot.sum > 0 && centres.ring.sum > 0, 'the dot and the ring should both show');
  const off = Math.hypot(centres.dot.x - centres.ring.x, centres.dot.y - centres.ring.y);
  assert.ok(off < 1, `the dot's centre should be under 1px from the ring's; it is ${off.toFixed(2)}px off (${JSON.stringify(centres)})`);
});

/** The line beside the Now panel, and what the owner sees of the panel: its width, its command area, its card and the page. */
const divider = () => page.getByRole('separator', { name: 'Width of the Now panel' });
const panel = async () => {
  await page.locator('.readout .sa').waitFor(WAIT);
  return page.locator('.readout').evaluate((el) => ({
    width: el.getBoundingClientRect().width, area: (el.querySelector('.sa') as HTMLElement).getBoundingClientRect().width,
    room: (el.parentElement as HTMLElement).clientWidth, rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
    over: document.documentElement.scrollWidth - innerWidth, selected: String(getSelection()),
  }));
};
/** Drags the line sideways by some pixels, in steps as a hand does. */
async function dragLine(by: number) {
  const box = await divider().boundingBox();
  assert.ok(box);
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + by, y, { steps: 5 });
  await page.mouse.up();
}
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) <= 1, `${what}: ${a} should be ${b}`);

test('dragging the line beside the Now panel widens the command area, for every run and after a reload', async () => {
  await open('#/run/214');
  const before = await panel();
  near(before.width, Math.min(30 * before.rem, Math.max(21 * before.rem, 0.32 * before.room)), 'the normal width');
  await dragLine(-150);
  const wide = await panel();
  near(wide.width, before.width + 150, 'the panel after the drag');
  near(wide.area, before.area + 150, 'the command area after the drag');
  assert.equal(wide.selected, '', 'dragging should select no text');
  assert.equal(await divider().getAttribute('aria-valuenow'), String(Math.round(wide.width)));

  await page.reload();
  near((await panel()).width, wide.width, 'the panel after a reload');
  await open('#/run/219');
  near((await panel()).width, wide.width, 'the panel of another run');

  await dragLine(40);
  near((await panel()).width, wide.width - 40, 'the panel dragged back');
  await divider().dblclick();
  near((await panel()).width, before.width, 'the panel after a double-click');
  await page.reload();
  near((await panel()).width, before.width, 'the panel after a double-click and a reload');
});

test('the line drags the full distance when selected text spans it', async () => {
  await open('#/run/214');
  const before = await panel();
  await page.keyboard.press('Control+a');
  assert.notEqual((await panel()).selected, '', 'the text should be selected');
  await dragLine(-100);
  near((await panel()).width, before.width + 100, 'the panel after the drag to the left');
  await page.keyboard.press('Control+a');
  await dragLine(60);
  near((await panel()).width, before.width + 40, 'the panel after the drag to the right');
});

test('the Now panel stops at 21rem and at 70% of its card, and the page never scrolls sideways', async () => {
  await open('#/run/214');
  await panel();
  await dragLine(-2000);
  const widest = await panel();
  near(widest.width, 0.7 * widest.room, 'the widest panel');
  assert.ok(widest.over <= 0, `the page should not scroll sideways: ${JSON.stringify(widest)}`);
  assert.equal(await divider().getAttribute('aria-valuemax'), await divider().getAttribute('aria-valuenow'));

  // The saved width no longer fits a smaller window.
  for (const width of [1100, 700]) {
    await page.setViewportSize({ width, height: 900 });
    const small = await panel();
    near(small.width, Math.max(21 * small.rem, 0.7 * small.room), `the panel at ${width}px`);
    await page.waitForFunction((now) => document.querySelector('[role=separator]')?.getAttribute('aria-valuenow') === now, String(Math.round(small.width)), WAIT);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  near((await panel()).width, widest.width, 'the panel back in the large window');
  await dragLine(2000);
  const least = await panel();
  near(least.width, 21 * least.rem, 'the narrowest panel');
  await divider().press('ArrowLeft');
  assert.ok((await panel()).width > least.width + 5, 'the arrow key should widen the panel');
});

// A finished step opened on Live: a desk's page, the run cards and a phone's run page.
for (const [width, hash, name] of [[1440, '#/run/214', '.readout .sa'], [2560, '#/live', '.rc .sa'], [390, '#/run/214', '.sa']] as const) {
  test(`a finished review opens on Live with its finding, stays still while the run goes on, and Back to now returns, at ${width}px`, async () => {
    const fake = await startFakeApi({ dist: DIST, liveLogs: true });
    try {
      await logIn(page.context(), fake.link);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${fake.base}/${hash}`);
      const area = page.locator(name).first();
      await area.getByText('Following now').waitFor(WAIT);
      const height = async () => (await area.boundingBox())?.height ?? 0;
      const normal = await height();
      // A phone folds the first round.
      if (width === 390) await page.locator('button.fold').click();
      const node = (step: string) => page.getByRole('button', { name: new RegExp(`^${step}, `) }).first();
      const review = node('review');
      assert.match(await review.getAttribute('aria-label') ?? '', /^review, agent session, done, 4m40s$/);
      await review.focus();
      await page.keyboard.press('Enter');
      await area.getByText('The table then fails on').waitFor(WAIT);
      assert.equal(await review.getAttribute('aria-pressed'), 'true');
      assert.match(await area.locator('[data-usage]').textContent() ?? '', /33 turns · 4m39s · 100k in \(92% cached\) · 8\.0k out · ≈ \$0\.60/);
      assert.ok(await height() >= normal, 'an opened step is never smaller');

      // The gate's result is longer than the area may be: it scrolls inside, and stays where the reader left it.
      await node('gate').click();
      await area.getByText('confidence 88').waitFor(WAIT);
      const body = area.locator('[role=group]');
      const place = () => body.evaluate((el) => ({ top: el.scrollTop, scrolls: el.scrollHeight > el.clientHeight, area: (el.closest('.sa') as HTMLElement).getBoundingClientRect().height,
        text: el.textContent, sideways: document.documentElement.scrollWidth - innerWidth, inside: el.scrollWidth - el.clientWidth }));
      await body.evaluate((el) => { el.scrollTop = 90; });
      const before = await place();
      assert.deepEqual([before.top, before.scrolls, before.area], [90, true, 480], JSON.stringify(before));
      assert.ok(before.sideways <= 0 && before.inside <= 0, `nothing should scroll sideways: ${JSON.stringify(before)}`);
      fake.addStep(214, '⚙ # Run them again\nnpm test');
      await page.locator('.now', { hasText: 'Run them again' }).waitFor(WAIT);
      assert.deepEqual(await place(), before);
      const got = () => sent.filter((r) => r.path === '/api/runs/score-pad/214/steps').length;
      assert.equal(got(), 1, 'the results should be read once');

      if (width === 390) {
        await page.waitForFunction(() => { const r = document.querySelector('.sa')?.getBoundingClientRect(); return r && r.top >= 0 && r.top < innerHeight / 2; }, null, WAIT);
        const small = await page.locator('.vr button, button.fold').evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().height < 44).length);
        assert.equal(small, 0, 'each step should be at least 44px high');
      }
      await area.getByRole('button', { name: 'Back to now' }).click();
      await area.getByText('Following now').waitFor(WAIT);
      assert.equal(await height(), normal);
      assert.equal(await page.locator('[aria-pressed=true].nd, [aria-pressed=true].vb').count(), 0);
    } finally {
      await fake.close();
    }
  });
}
