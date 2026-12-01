// Ctrl-C stops the factory promptly, even in the middle of a poll.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { world } from './world.mjs';
import { gate, clean, implement, factoryComments } from './steps.mjs';

test('Ctrl-C during a poll stops at once, without waiting out pollSec', async () => {
  // A busy machine may take a while to stop, so the check allows 2 minutes; waiting out pollSec would take 10 minutes.
  const w = await world({ settings: { pollSec: 600 } });
  try {
    w.slowLists(1000); // the first poll's list call is still running when Ctrl-C comes
    const f = w.start();
    await w.until(() => f.output().includes('factory started'), 20000, 'the start');
    const sent = Date.now();
    f.signal('SIGINT');
    const code = await Promise.race([f.exited, new Promise((r) => setTimeout(() => r('still running'), 120_000).unref())]);
    assert.equal(code, 0, f.output());
    assert.ok(Date.now() - sent < 120_000);
    assert.match(f.output(), /stopped/);
  } finally { w.close(); }
});

test('Ctrl-C during a poll starts no run', async () => {
  const w = await world({ settings: { pollSec: 600 } });
  try {
    const n = w.issue({ labels: ['agent:implement'] });
    w.script(n, [gate(90), implement({ 'src/a.js': 'export const a = 2;\n' }, 'Change a'), clean]);
    w.slowLists(1000); // the first poll's list calls are still running when Ctrl-C comes
    const f = w.start();
    await w.until(() => f.output().includes('factory started'), 20000, 'the start');
    f.signal('SIGINT');
    assert.equal(await f.exited, 0, f.output());
    assert.doesNotMatch(f.output(), /implement started/);
    assert.deepEqual(w.claudeCalls(), []);
    assert.ok(!w.item(n).labels.includes('agent:in-progress'));
  } finally { w.close(); }
});

test('after a fatal error no run is left going once the lock is free', async () => {
  const w = await world();
  try {
    const n = w.issue({ labels: ['agent:implement'] });
    // The implement session plants config in the clone, which stops the whole factory on its next poll, and then runs on.
    w.script(n, [gate(90), { ...implement({ 'src/a.js': 'export const a = 2;\n' }, 'Change a'), gitConfig: { 'credential.helper': '!true' }, hang: true }]);
    const f = w.start();
    // The hanging session would end by itself after 60 seconds; the factory must not wait for it.
    const code = await Promise.race([f.exited, new Promise((r) => setTimeout(() => r('still running'), 30_000).unref())]);
    assert.equal(code, 1, f.output());
    assert.match(f.output(), /clone's git config .* was changed/);
    assert.ok(!existsSync(join(w.runDir, 'factory.lock')), 'the lock is free');
    // Nothing of the run goes on: it says nothing more on GitHub, and recover() re-queues it on the next start.
    const calls = w.state().calls.length;
    await new Promise((r) => setTimeout(r, 3000));
    assert.equal(w.state().calls.length, calls);
    assert.deepEqual(factoryComments(w, n), []);
    assert.ok(w.item(n).labels.includes('agent:in-progress'));
  } finally { w.close(); }
});
