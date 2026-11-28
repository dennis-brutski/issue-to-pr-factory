import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../lib/exec.mjs';

/** @type {(code: string) => [string, string[]]} */
const node = (code) => [process.execPath, ['-e', code]];

test('onLine gets each stdout line as it arrives, and stdout is still whole', async () => {
  const lines = [];
  const [cmd, args] = node("process.stdout.write('a\\nb'); setTimeout(() => process.stdout.write('c\\nd\\n'), 50)");
  const r = await run(cmd, args, { onLine: (l) => lines.push(l) });
  assert.deepEqual(lines, ['a', 'bc', 'd']);
  assert.equal(r.stdout, 'a\nbc\nd\n');
});

test('the last line without a line break still reaches onLine', async () => {
  const lines = [];
  const [cmd, args] = node("process.stdout.write('x\\ny')");
  await run(cmd, args, { onLine: (l) => lines.push(l) });
  assert.deepEqual(lines, ['x', 'y']);
});

test('an aborted signal kills the whole process group and says it was stopped, not timed out', async () => {
  const ac = new AbortController();
  // A child that starts a grandchild and prints its pid, then both wait.
  const [cmd, args] = node(`const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
    console.log(c.pid); setTimeout(() => {}, 60000);`);
  let grandchild;
  const r = await run(cmd, args, { signal: ac.signal, onLine: (l) => { grandchild = Number(l); ac.abort(); } });
  assert.equal(r.stopped, true);
  assert.equal(r.timedOut, false);
  await new Promise((res) => setTimeout(res, 100));
  assert.throws(() => process.kill(grandchild, 0), /ESRCH/, 'the grandchild is gone too');
});

test('a signal aborted before the start stops the program at once', async () => {
  const ac = new AbortController();
  ac.abort();
  const [cmd, args] = node('setTimeout(() => {}, 60000)');
  const r = await run(cmd, args, { signal: ac.signal });
  assert.equal(r.stopped, true);
});

test('without a signal nothing is stopped', async () => {
  const [cmd, args] = node('');
  assert.equal((await run(cmd, args)).stopped, false);
});
