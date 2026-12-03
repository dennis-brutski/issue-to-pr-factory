import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cockpitRoutes } from '../lib/cockpit-api.mjs';
import { config } from './fixtures/config.mjs';
import { stopped } from '../lib/comments.mjs';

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
