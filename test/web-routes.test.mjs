import { test } from 'node:test';
import assert from 'node:assert/strict';
import { match, readJson } from '../lib/web-routes.mjs';

const stop = () => ({ status: 200, body: {} });
const list = () => ({ status: 200, body: [] });
const routes = { 'POST /api/runs/:issue/stop': stop, 'GET /api/inbox': list };

test('match finds a route and gives its params as numbers', () => {
  assert.deepEqual(match('POST', '/api/runs/12/stop', routes), { handler: stop, params: { issue: 12 } });
});

test('match finds a route without params', () => {
  assert.deepEqual(match('GET', '/api/inbox', routes), { handler: list, params: {} });
});

test('a param must be digits only', () => {
  assert.equal(match('POST', '/api/runs/abc/stop', routes), null);
  assert.equal(match('POST', '/api/runs/1a/stop', routes), null);
  assert.equal(match('POST', '/api/runs//stop', routes), null);
});

test('match needs the whole path', () => {
  assert.equal(match('POST', '/api/runs/12/stop/x', routes), null);
  assert.equal(match('POST', '/api/runs/12', routes), null);
});

test('match needs the method', () => {
  assert.equal(match('GET', '/api/runs/12/stop', routes), null);
  assert.equal(match('DELETE', '/api/runs/12/stop', routes), null);
});

test('readJson takes an empty body as {}', () => {
  assert.deepEqual(readJson(''), { ok: true, value: {} });
});

test('readJson parses JSON', () => {
  assert.deepEqual(readJson('{"a":1}'), { ok: true, value: { a: 1 } });
});

test('readJson refuses what is not JSON with a plain error', () => {
  for (const text of ['not json', '[1']) {
    const r = readJson(text);
    assert.equal(r.ok, false, text);
    assert.equal(typeof (/** @type {any} */ (r).error), 'string');
    assert.notEqual(/** @type {any} */ (r).error, '');
  }
});
