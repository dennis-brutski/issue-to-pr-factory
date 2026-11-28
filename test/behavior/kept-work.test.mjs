// A run that stopped mid-session leaves uncommitted work; the next implement run keeps it as a commit and goes on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { world } from './world.mjs';
import { gate, clean, implement, settled } from './steps.mjs';

test('uncommitted work a stopped run left ends in the pull request as its own commit', async () => {
  const w = await world();
  try {
    const n = w.issue({ labels: ['agent:implement'] });
    // Run 1 writes but never commits, and stops; its sandbox leaves placeholders behind too.
    w.script(n, [gate(90), { session: 'implement', write: { 'src/a.js': 'export const a = 2;\n' }, placeholders: true, output: { status: 'incomplete', summary: 'Stuck', detail: 'Ran out of time' } }]);
    const f = w.start();
    await w.until(settled(w, n, 'agent:needs-human'), 20000, 'the first stop');

    w.script(n, [gate(90), implement({ 'src/b.js': 'export const b = 1;\n' }, 'Finish a and add b'), clean]);
    w.unlabel(n, 'agent:needs-human');
    await w.until(settled(w, n, 'agent:done'), 20000, 'a pull request');
    assert.match(f.output(), new RegExp(`#${n} +│ kept uncommitted work from a stopped run as [0-9a-f]{7}`));
    const branch = w.branch(`factory/issue-${n}`);
    assert.deepEqual(branch?.subjects, ['Keep work left by a stopped run', 'Finish a and add b']);
    assert.deepEqual(branch?.files.sort(), ['src/a.js', 'src/b.js']);
    const impl = w.claudeCalls().filter((c) => c.issue === n && c.session === 'implement').at(-1);
    assert.match(impl.prompt, /unfinished work from a stopped run/);
    f.signal('SIGINT'); await f.exited;
  } finally { w.close(); }
});
