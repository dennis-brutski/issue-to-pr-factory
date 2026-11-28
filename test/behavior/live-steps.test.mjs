// A session's step that runs long leaves a line in the log, also when the output is piped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { world } from './world.mjs';
import { gate, settled } from './steps.mjs';

test('a step that runs long shows in the piped output; the steps themselves do not', async () => {
  const w = await world({ settings: { longStepMs: [1000, 1000] } }); // 2 and 5 minutes in real runs
  try {
    const n = w.issue({ labels: ['agent:implement'] });
    w.script(n, [{ ...gate(40, ['Which one?']), commands: ['node test/conn.test.mjs'], delayMs: 2500 }]);
    const f = w.start();
    await w.until(settled(w, n, 'agent:needs-human'), 20000, 'the gate to park');
    const out = f.output();
    assert.match(out, /#1 +│ gate +· ⏳ 1s on: ⚙ node test\/conn\.test\.mjs/);
    assert.match(out, /#1 +│ gate +· ⏳ 2s on: ⚙ node test\/conn\.test\.mjs/);
    assert.doesNotMatch(out, /step:/);
    f.signal('SIGINT'); await f.exited;
  } finally { w.close(); }
});
