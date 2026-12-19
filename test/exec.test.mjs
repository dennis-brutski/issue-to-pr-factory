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

// A child that starts a grandchild, prints its pid, then prints nothing more.
const quietAfterPid = node(`const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  console.log(c.pid); setTimeout(() => {}, 60000);`);

test('no stdout line for idleMs kills the whole process group and says it went idle', async () => {
  let grandchild;
  const r = await run(...quietAfterPid, { idleMs: 3000, onLine: (l) => { grandchild = Number(l); } });
  assert.equal(r.idle, true);
  assert.equal(r.timedOut, false);
  await new Promise((res) => setTimeout(res, 100));
  assert.throws(() => process.kill(grandchild, 0), /ESRCH/, 'the grandchild is gone too');
});

test('each stdout line starts the idle time again, so a program that keeps printing runs past it', async () => {
  const [cmd, args] = node("let n = 0; const t = setInterval(() => { console.log(n); if (++n === 8) clearInterval(t); }, 500)");
  const r = await run(cmd, args, { idleMs: 10_000, onLine: () => {} });
  assert.equal(r.idle, false);
  assert.equal(r.code, 0);
  assert.equal(r.stdout.split('\n').length, 9);
});

test('the total timeout still ends a program that keeps printing', async () => {
  const [cmd, args] = node("setInterval(() => console.log('x'), 50)");
  const r = await run(cmd, args, { idleMs: 10_000, timeoutMs: 4000, onLine: () => {} });
  assert.equal(r.timedOut, true);
  assert.equal(r.idle, false);
});

test('a multi-byte character split across two chunks arrives whole, also in onLine', async () => {
  const lines = [];
  // "é" is two bytes, "🏭" four: each is written half in one chunk, half in the next.
  const code = "const b = Buffer.from('é🏭\\n'); const w = (x) => new Promise((r) => process.stdout.write(x, r)); const e = (x) => new Promise((r) => process.stderr.write(x, r));"
    + " (async () => { await w(b.subarray(0, 1)); await e(b.subarray(0, 3)); await new Promise((r) => setTimeout(r, 50));"
    + " await w(b.subarray(1, 4)); await new Promise((r) => setTimeout(r, 50)); await w(b.subarray(4)); await e(b.subarray(3)); })()";
  const r = await run(...node(code), { onLine: (l) => lines.push(l) });
  assert.equal(r.stdout, 'é🏭\n');
  assert.equal(r.stderr, 'é🏭\n');
  assert.deepEqual(lines, ['é🏭']);
});

test('raw gives the output as bytes, undamaged', async () => {
  const [cmd, args] = node("process.stdout.write(Buffer.from([0x89, 0x50, 0, 0xff, 0x0a]))");
  const r = await run(cmd, args, { raw: true });
  assert.deepEqual([r.code, r.stdout, [...r.bytes]], [0, '', [0x89, 0x50, 0, 0xff, 0x0a]]);
});
