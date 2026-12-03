import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cockpitRoutes } from '../lib/cockpit-api.mjs';
import { config } from './fixtures/config.mjs';
import { stopped, reasons } from '../lib/comments.mjs';

/** The routes with a fake board whose stop answers `running`, and the log lines they write. */
function setup(running) {
  /** @type {string[]} */
  const lines = [];
  /** @type {number[]} */
  const stops = [];
  const board = { stop: (/** @type {number} */ n) => { stops.push(n); return running; } };
  const routes = cockpitRoutes(/** @type {any} */ ({ cfg: {}, gh: {}, board, log: (m) => lines.push(m), ws: {} }));
  const stop = routes['POST /api/runs/:issue/stop'];
  return { lines, stops, stop };
}

test('stop on a running session stops it, answers 200 and logs it', async () => {
  const { lines, stops, stop } = setup(true);
  const r = await stop({ params: { issue: 7 }, body: {}, query: new URLSearchParams() });
  assert.deepEqual(r, { status: 200, body: { stopped: 7 } });
  assert.deepEqual(stops, [7]);
  assert.deepEqual(lines, ['#7 cockpit: stopped']);
});

test('stop with no session running answers 409 and logs nothing', async () => {
  const { lines, stop } = setup(false);
  const r = await stop({ params: { issue: 7 }, body: {}, query: new URLSearchParams() });
  assert.deepEqual(r, { status: 409, body: { error: '#7 has no session running' } });
  assert.deepEqual(lines, []);
});

/** The inbox route with fake `gh` lists, a clock the test moves, and how often each list was read. */
function inboxSetup({ fail = null } = {}) {
  const calls = { candidates: 0, open: 0 };
  let time = 1_000_000;
  const cfg = { ...config, repo: 'me/web', runDir: '/f/runs/web' };
  const candidates = [{ number: 7, kind: 'issue', title: 'Item 7', body: 'Body 7', labels: [cfg.states.needsHuman], headRef: null,
    comments: [{ author: cfg.owner, body: stopped('implement', 'It broke.', cfg.states.needsHuman), at: '2026-11-01T01:00:00Z' }] }];
  const openIssues = [{ number: 9, title: 'Issue 9', url: 'https://github.com/me/web/issues/9', body: 'Do it.', labels: [], blockedBy: [],
    subIssues: { total: 0, completed: 0 }, pullRequests: [], priority: null, effort: null }];
  const gh = {
    listCandidates: async () => { calls.candidates++; if (fail) throw new Error(fail); return candidates; },
    listOpenIssues: async () => { calls.open++; return openIssues; },
  };
  const routes = cockpitRoutes(/** @type {any} */ ({ cfg, gh, board: {}, log: () => {}, ws: {}, now: () => time }));
  const get = () => routes['GET /api/inbox']({ params: {}, body: {}, query: new URLSearchParams() });
  return { calls, get, later: (ms) => { time += ms; } };
}

test('the inbox route answers the stopped items and the ready issues', async () => {
  const { get } = inboxSetup();
  const r = /** @type {any} */ (await get());
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.stopped.map((s) => [s.number, s.stage]), [[7, 'implement']]);
  assert.deepEqual(r.body.ready.map((i) => i.number), [9]);
  assert.deepEqual(r.body.setup, []);
});

test('a second inbox call within 15 s does not call gh again; one after does', async () => {
  const { calls, get, later } = inboxSetup();
  await get();
  later(14_000);
  const again = await get();
  assert.equal(again.status, 200);
  assert.deepEqual(calls, { candidates: 1, open: 1 });
  later(2_000);
  await get();
  assert.deepEqual(calls, { candidates: 2, open: 2 });
});

test('a gh error answers 502 with its message cut to 300 characters, and is not cached', async () => {
  const { calls, get } = inboxSetup({ fail: `gh failed: ${'x'.repeat(400)}` });
  const r = /** @type {any} */ (await get());
  assert.equal(r.status, 502);
  assert.equal(r.body.error.length, 300);
  assert.match(r.body.error, /^could not read GitHub: gh failed: x+$/);
  await get();
  assert.equal(calls.candidates, 2);
});

test('a gh failure that is not an Error answers 502 with what it threw', async () => {
  const gh = { listCandidates: async () => { throw 'gh: no network'; }, listOpenIssues: async () => [] };
  const routes = cockpitRoutes(/** @type {any} */ ({ cfg: config, gh, board: {}, log: () => {}, ws: {} }));
  const r = await routes['GET /api/inbox']({ params: {}, body: {}, query: new URLSearchParams() });
  assert.deepEqual(r, { status: 502, body: { error: 'could not read GitHub: gh: no network' } });
});

/** The retry and approve routes with a fake `gh` that keeps labels and comments and records each write in order. */
function actionSetup({ failRemove = null, labels = null, stop = stopped('implement', 'It broke.', config.states.needsHuman) } = {}) {
  const cfg = { ...config, repo: 'me/web', runDir: '/f/runs/web' };
  /** @type {any[][]} */
  const calls = [];
  /** @type {string[]} */
  const lines = [];
  const candidate = { number: 7, kind: 'issue', title: 'Item 7', body: 'Body 7', labels: labels ?? [cfg.states.needsHuman], headRef: null,
    comments: [{ author: cfg.owner, body: stop, at: '2026-11-01T01:00:00Z' }] };
  const open = { number: 9, title: 'Issue 9', url: 'https://github.com/me/web/issues/9', body: 'Do it.', labels: [], blockedBy: [],
    subIssues: { total: 0, completed: 0 }, pullRequests: [], priority: null, effort: null };
  const find = (n) => [candidate, open].find((i) => i.number === n);
  const gh = {
    listCandidates: async () => [candidate].filter((c) => c.labels.length),
    listOpenIssues: async () => [open],
    comment: async (_c, n, body) => { calls.push(['comment', n, body]); candidate.comments.push({ author: cfg.owner, body, at: '2026-11-02T00:00:00Z' }); },
    addLabel: async (_c, n, label) => { calls.push(['addLabel', n, label]); find(n).labels.push(label); },
    removeLabel: async (_c, n, label) => {
      calls.push(['removeLabel', n, label]);
      if (failRemove) { const message = failRemove; failRemove = null; throw new Error(message); }
      const i = find(n); i.labels = i.labels.filter((l) => l !== label);
    },
  };
  const routes = cockpitRoutes(/** @type {any} */ ({ cfg, gh, board: {}, log: (m) => lines.push(m), ws: {} }));
  const retry = (n, body = {}) => routes['POST /api/items/:n/retry']({ params: { n }, body, query: new URLSearchParams() });
  const approve = (n, body) => routes['POST /api/issues/:n/approve']({ params: { n }, body, query: new URLSearchParams() });
  return { cfg, calls, lines, retry, approve, candidate, open };
}

test('a retry with an answer posts it first, as it is, then removes needs-human, and logs it', async () => {
  const { cfg, calls, lines, retry } = actionSetup();
  const r = await retry(7, { answer: 'Use b.' });
  assert.deepEqual(r, { status: 200, body: { retried: 7 } });
  assert.deepEqual(calls, [['comment', 7, 'Use b.'], ['removeLabel', 7, cfg.states.needsHuman]]);
  assert.deepEqual(lines, ['#7 cockpit: retried, with an answer']);
});

test('a retry without an answer only removes needs-human, and logs it', async () => {
  const { cfg, calls, lines, retry } = actionSetup();
  assert.deepEqual(await retry(7), { status: 200, body: { retried: 7 } });
  assert.deepEqual(calls, [['removeLabel', 7, cfg.states.needsHuman]]);
  assert.deepEqual(lines, ['#7 cockpit: retried']);
});

test('an implement draft retry adds the implement trigger before it removes needs-human', async () => {
  const stop = stopped('implement', reasons.draft('https://github.com/me/web/pull/8', '- package.json'), config.states.needsHuman);
  const { cfg, calls, retry } = actionSetup({ stop });
  assert.equal((await retry(7, { answer: 'Go.' })).status, 200);
  assert.deepEqual(calls, [['comment', 7, 'Go.'], ['addLabel', 7, cfg.triggers.implement], ['removeLabel', 7, cfg.states.needsHuman]]);
});

test('a double retry: the second is 409 and only one comment is posted', async () => {
  const { calls, lines, retry } = actionSetup();
  await retry(7, { answer: 'Use b.' });
  const again = await retry(7, { answer: 'Use b.' });
  assert.deepEqual(again, { status: 409, body: { error: '#7 is not waiting for you' } });
  assert.equal(calls.filter((c) => c[0] === 'comment').length, 1);
  assert.equal(lines.length, 1);
});

test('a retry of an item without needs-human is 409 and changes nothing', async () => {
  const { calls, retry } = actionSetup({ labels: ['agent:review'] });
  assert.deepEqual(await retry(7), { status: 409, body: { error: '#7 is not waiting for you' } });
  assert.deepEqual(calls, []);
});

test('an answer of 20 001 characters is 400, and gh is not called', async () => {
  const { calls, retry } = actionSetup();
  const r = /** @type {any} */ (await retry(7, { answer: 'x'.repeat(20_001) }));
  assert.equal(r.status, 400);
  assert.match(r.body.error, /20 000 characters/);
  assert.deepEqual(calls, []);
  assert.equal((await retry(7, { answer: 'x'.repeat(20_000) })).status, 200);
});

test('an answer that is not text is 400', async () => {
  const { retry } = actionSetup();
  assert.equal((await retry(7, { answer: 5 })).status, 400);
});

test('a failing removeLabel after the comment is 502 with "posted your answer"; a retry without an answer then only changes the labels', async () => {
  const { cfg, calls, lines, retry } = actionSetup({ failRemove: `gh: HTTP 500 ${'y'.repeat(400)}` });
  const r = /** @type {any} */ (await retry(7, { answer: 'Use b.' }));
  assert.equal(r.status, 502);
  assert.match(r.body.error, /^posted your answer, but could not remove agent:needs-human: gh: HTTP 500 y+$/);
  assert.equal(r.body.error.length, 300);
  assert.deepEqual(lines, []);
  assert.deepEqual(await retry(7), { status: 200, body: { retried: 7 } });
  assert.deepEqual(calls, [['comment', 7, 'Use b.'], ['removeLabel', 7, cfg.states.needsHuman], ['removeLabel', 7, cfg.states.needsHuman]]);
});

test('a failing gh before anything was done is 502 and says nothing was posted', async () => {
  const { retry } = actionSetup({ failRemove: 'gh: no network' });
  assert.deepEqual(await retry(7), { status: 502, body: { error: 'could not remove agent:needs-human: gh: no network' } });
});

test('approve for implement adds the implement trigger and logs it; a second approve is 409', async () => {
  const { cfg, calls, lines, approve } = actionSetup();
  assert.deepEqual(await approve(9, { stage: 'implement' }), { status: 200, body: { approved: 9, stage: 'implement' } });
  assert.deepEqual(calls, [['addLabel', 9, cfg.triggers.implement]]);
  assert.deepEqual(lines, ['#9 cockpit: approved for implement']);
  assert.deepEqual(await approve(9, { stage: 'implement' }), { status: 409, body: { error: `#9 has ${cfg.triggers.implement}` } });
  assert.equal(calls.length, 1);
});

test('approve for explore adds the explore trigger', async () => {
  const { cfg, calls, lines, approve } = actionSetup();
  assert.deepEqual(await approve(9, { stage: 'explore' }), { status: 200, body: { approved: 9, stage: 'explore' } });
  assert.deepEqual(calls, [['addLabel', 9, cfg.triggers.explore]]);
  assert.deepEqual(lines, ['#9 cockpit: approved for explore']);
});

test('approve for another stage is 400, and an issue that is not open is 409', async () => {
  const { calls, approve } = actionSetup();
  assert.equal((await approve(9, { stage: 'review' })).status, 400);
  assert.equal((await approve(9, {})).status, 400);
  assert.deepEqual(await approve(12, { stage: 'implement' }), { status: 409, body: { error: '#12 is not open' } });
  assert.deepEqual(calls, []);
});

test('a body that is not a JSON object is 400 on retry and on approve, and gh is not called', async () => {
  const { calls, retry, approve } = actionSetup();
  for (const body of [null, 5, 'text', [1]]) {
    assert.deepEqual(await retry(7, body), { status: 400, body: { error: 'send the body as a JSON object' } });
    assert.deepEqual(await approve(9, body), { status: 400, body: { error: 'send the body as a JSON object' } });
  }
  assert.deepEqual(calls, []);
});
