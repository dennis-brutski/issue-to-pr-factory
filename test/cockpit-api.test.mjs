import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cockpitRoutes } from '../lib/cockpit-api.mjs';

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
