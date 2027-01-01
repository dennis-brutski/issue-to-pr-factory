// A session that hits the Claude plan's usage limit: the factory waits for the reset, then runs the issue again by itself.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { world } from './world.mjs';
import { gate, clean, implement, settled, factoryComments, AT_ONCE } from './steps.mjs';

// What the real CLI writes when the limit is hit; the failure's text comes from the agent and does not count.
const limitHit = (reset) => ({ session: 'gate', rateLimit: { status: 'rejected', ...reset, rateLimitType: 'five_hour' }, result: { is_error: true, result: "You've hit your limit" } });

// The reset is a real time: the test checks it against the clock. The factory and the test must be done with the wait's
// start before it, which took 0.16 s at most on 4 busy cores.
const RESETS_IN = 2;
// Not next to the others: they can hold up the wait's start, which must be over before the reset.
test('a usage limit stops the run without needs-human, waits for the reset, then the issue runs again', async () => {
  const w = await world();
  try {
    const n = w.issue({ labels: ['agent:implement'] });
    w.script(n, [limitHit({ resetsIn: RESETS_IN }), gate(90), implement({ 'src/a.js': 'export const a = 2;\n' }, 'Change a'), clean]);
    const f = w.start();
    // The comment can be there before the line has come from the factory's thread.
    await w.until(() => factoryComments(w, n).length > 0 && /waiting until/.test(f.output()), 20000, 'the waiting comment and line');
    assert.match(f.output(), /usage limit reached; waiting until \d{4}-\d\d-\d\d \d\d:\d\d/);
    assert.match(factoryComments(w, n)[0].body, /usage limit/);
    assert.ok(w.item(n).labels.includes('agent:implement'));
    assert.ok(!w.item(n).labels.includes('agent:needs-human'));
    await w.until(() => !w.item(n).labels.includes('agent:in-progress'), 20000, 'the run to end');
    await w.until(settled(w, n, 'agent:done'), 40000, 'the run after the reset');
    const [first, second] = w.claudeCalls();
    // Nothing started during the wait: the next session (the gate) came no sooner than the reset the first one reported.
    const resetsAt = Math.ceil(first.at / 1000) + RESETS_IN;
    assert.equal(second.session, 'gate');
    assert.ok(second.at >= resetsAt * 1000, `the gate after the limit started ${resetsAt * 1000 - second.at} ms before the reset`);
    assert.ok(Date.now() >= resetsAt * 1000);
    assert.equal(f.output().split('waiting until').length - 1, 1);
    assert.equal(factoryComments(w, n).filter((c) => /usage limit/.test(c.body)).length, 1);
    f.signal('SIGINT'); await f.exited;
  } finally { w.close(); }
});

describe('usage limit', { concurrency: AT_ONCE }, () => {
  test('--local has no plan limit: a failure that looks like one stops as today', async () => {
    const w = await world({ settings: { local: { baseUrl: 'http://127.0.0.1:9', model: 'local-model' } } });
    try {
      const n = w.issue({ labels: ['agent:implement'] });
      w.script(n, [limitHit({ resetsAt: Math.ceil(Date.now() / 1000) + 3600 })]);
      const f = w.start(['--local']);
      await w.until(settled(w, n, 'agent:needs-human'), 20000, 'agent:needs-human');
      assert.doesNotMatch(f.output(), /waiting until/);
      f.signal('SIGINT'); await f.exited;
    } finally { w.close(); }
  });

  test('a poll during the wait names the usage limit and its reset time, not labelled issues', async () => {
    const w = await world();
    try {
      const n = w.issue({ labels: ['agent:implement'] });
      const resetsAt = Math.ceil(Date.now() / 1000) + 3600;
      const reset = new Date(resetsAt * 1000);
      const pad = (v) => String(v).padStart(2, '0');
      const today = new Date();
      const sameDay = reset.getFullYear() === today.getFullYear() && reset.getMonth() === today.getMonth() && reset.getDate() === today.getDate();
      // Only the time when the reset is today; past midnight the factory prints the date too.
      const hhmm = `${sameDay ? '' : `${reset.getFullYear()}-${pad(reset.getMonth() + 1)}-${pad(reset.getDate())} `}${pad(reset.getHours())}:${pad(reset.getMinutes())}`;
      w.script(n, [limitHit({ resetsAt })]);
      const f = w.start();
      await w.until(() => /usage limit reached; waiting until/.test(f.output()), 20000, 'the wait');
      await w.until(() => f.output().includes(`0 eligible · usage limit until ${hhmm}`), 20000, 'a poll during the wait');
      const afterWait = f.output().slice(f.output().indexOf('usage limit reached; waiting until'));
      assert.doesNotMatch(afterWait, /labelled issues/);
      assert.doesNotMatch(afterWait, /0 eligible(?! · usage limit)/);
      f.signal('SIGINT'); await f.exited;
    } finally { w.close(); }
  });
});
