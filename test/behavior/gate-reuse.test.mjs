// A passing gate is saved; the next run on the same, unchanged issue reuses it instead of running a gate session again.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { world } from './world.mjs';
import { gate, clean, implement, settled, factoryComments, AT_ONCE } from './steps.mjs';

const limitHit = (session) => ({ session, rateLimit: { status: 'rejected', resetsIn: 3, rateLimitType: 'five_hour' }, result: { is_error: true, result: "You've hit your limit" } });
const gates = (w) => w.claudeCalls().filter((c) => c.session === 'gate').length;
const gatePass = (w, n) => join(w.runDir, 'logs', `issue-${n}`, 'gate-pass.json');
const unfinished = { session: 'implement', output: { status: 'incomplete', summary: 'Stuck', detail: 'Could not find the file' } };

describe('gate reuse', { concurrency: AT_ONCE }, () => {
  test('an issue stopped at the usage limit runs again with no gate session and gets its pull request', async () => {
    const w = await world();
    try {
      const n = w.issue({ labels: ['agent:implement'] });
      w.script(n, [gate(90), limitHit('implement'), implement({ 'src/a.js': 'export const a = 2;\n' }, 'Change a'), clean]);
      const f = w.start();
      await w.until(() => factoryComments(w, n).some((c) => /usage limit/.test(c.body)), 20000, 'the waiting comment');
      await w.until(settled(w, n, 'agent:done'), 40000, 'the run after the reset');
      assert.equal(gates(w), 1);
      assert.deepEqual(w.claudeCalls().map((c) => c.session), ['gate', 'implement', 'implement', 'review']);
      assert.match(f.output(), new RegExp(`#${n}\\s+│ gate · reused the passing gate from \\d\\d:\\d\\d`));
      assert.ok(w.pr(), 'a pull request');
      f.signal('SIGINT'); await f.exited;
    } finally { w.close(); }
  });

  test('an issue whose body changed after a passing gate runs a gate again', async () => {
    const w = await world();
    try {
      const n = w.issue({ labels: ['agent:implement'] });
      w.script(n, [gate(90), unfinished]);
      const f = w.start();
      await w.until(settled(w, n, 'agent:needs-human'), 20000, 'agent:needs-human');
      assert.ok(existsSync(gatePass(w, n)), 'the passing gate is saved');
      w.script(n, [gate(90), implement({ 'src/a.js': 'export const a = 2;\n' }, 'Change a'), clean]);
      w.edit(n, 'Do it in src/a.js.');
      w.unlabel(n, 'agent:needs-human');
      await w.until(settled(w, n, 'agent:done'), 20000, 'a pull request');
      assert.equal(gates(w), 2);
      assert.doesNotMatch(f.output(), /reused the passing gate/);
      f.signal('SIGINT'); await f.exited;
    } finally { w.close(); }
  });

  test('an issue whose gate stopped it runs a gate after the owner\'s answer', async () => {
    const w = await world();
    try {
      const n = w.issue({ labels: ['agent:implement'] });
      w.script(n, [gate(90), unfinished]);
      const f = w.start();
      await w.until(settled(w, n, 'agent:needs-human'), 20000, 'the first stop');
      assert.ok(existsSync(gatePass(w, n)), 'the passing gate is saved');
      // The owner's comment changes what the gate reads, so a new gate session runs; it stops the run and forgets the saved one.
      w.script(n, [gate(20, ['Which file?'])]);
      w.comment(n, 'Please be sure first.');
      w.unlabel(n, 'agent:needs-human');
      await w.until(() => gates(w) === 2 && settled(w, n, 'agent:needs-human')(), 20000, 'the gate stop');
      assert.ok(!existsSync(gatePass(w, n)), 'a gate that stops the run forgets the saved one');
      w.script(n, [gate(90), implement({ 'src/a.js': 'export const a = 2;\n' }, 'Change a'), clean]);
      w.comment(n, 'src/a.js');
      w.unlabel(n, 'agent:needs-human');
      await w.until(settled(w, n, 'agent:done'), 20000, 'a pull request');
      assert.equal(gates(w), 3);
      f.signal('SIGINT'); await f.exited;
    } finally { w.close(); }
  });
});
