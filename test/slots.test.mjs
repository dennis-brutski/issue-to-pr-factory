import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slots } from '../lib/slots.mjs';

// A run that ends when its end() is called: ok, or with an error.
const gate = () => {
  let end;
  const done = new Promise((resolve, reject) => { end = (err) => (err ? reject(err) : resolve('ok')); });
  return { done, end };
};
const tick = () => new Promise((r) => setImmediate(r));

test('with one slot, a second run starts only after the first ends', async () => {
  const take = slots(1), started = [], waits = [];
  const a = gate(), b = gate();
  const ra = take(() => { started.push('a'); return a.done; }, () => waits.push('a'));
  const rb = take(() => { started.push('b'); return b.done; }, () => waits.push('b'));
  await tick();
  assert.deepEqual(started, ['a']);
  assert.deepEqual(waits, ['b']);
  a.end();
  assert.equal(await ra, 'ok');
  await tick();
  assert.deepEqual(started, ['a', 'b']);
  b.end();
  assert.equal(await rb, 'ok');
});

test('a failing run frees its slot, and its error reaches the caller', async () => {
  const take = slots(1), started = [];
  const a = gate();
  const ra = take(() => { started.push('a'); return a.done; });
  const rb = take(() => { started.push('b'); return 'b done'; });
  a.end(new Error('check failed'));
  await assert.rejects(ra, /check failed/);
  assert.equal(await rb, 'b done');
  assert.deepEqual(started, ['a', 'b']);
});

test('a run that throws at once frees its slot', async () => {
  const take = slots(1);
  await assert.rejects(take(() => { throw new Error('boom'); }), /boom/);
  assert.equal(await take(() => 'next'), 'next');
});

test('a timed-out run frees its slot', async () => {
  const take = slots(1);
  const timedOut = take(async () => ({ ok: false, failed: 'npm test', output: '(timed out after 1 min)' }));
  const next = take(async () => 'next');
  assert.equal((await timedOut).ok, false);
  assert.equal(await next, 'next');
});

test('runs up to the number of slots at once, and says nothing while a slot is free', async () => {
  const take = slots(2), started = [], waits = [];
  const a = gate(), b = gate(), c = gate();
  const all = [a, b, c].map((g, i) => take(() => { started.push(i); return g.done; }, () => waits.push(i)));
  await tick();
  assert.deepEqual(started, [0, 1]);
  assert.deepEqual(waits, [2]);
  b.end();
  await tick(); await tick();
  assert.deepEqual(started, [0, 1, 2]);
  a.end(); c.end();
  await Promise.all(all);
});

test('waiting runs start in the order they came', async () => {
  const take = slots(1), started = [];
  const a = gate();
  const runs = [take(() => a.done), ...[1, 2, 3].map((i) => take(() => { started.push(i); }))];
  a.end();
  await Promise.all(runs);
  assert.deepEqual(started, [1, 2, 3]);
});
