// Parallel runs take turns at their checks: the full checks use every core.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { world } from './world.mjs';
import { gate, clean, implement, settled } from './steps.mjs';

// A check that marks its worktree busy until the test writes the file check-go in the run folder, and fails as soon as
// another worktree is busy too. Worktrees sit side by side in the run folder, and a check can read its neighbours.
const overlapCheck = `
const fs = require('fs'), path = require('path');
const busy = () => fs.readdirSync('..').filter((d) => d !== path.basename(process.cwd()) && fs.existsSync(path.join('..', d, '.check-busy')));
fs.writeFileSync('.check-busy', '');
const look = () => {
  const go = fs.existsSync('../../check-go'), seen = busy();
  if (!go && !seen.length) return setTimeout(look, 20);
  fs.rmSync('.check-busy');
  if (seen.length) { console.error('checks ran at the same time as ' + seen.join(', ')); process.exit(1); }
};
look();
`;

test('two issues that reach their checks together run them one after the other', async () => {
  const w = await world({ settings: { maxParallel: 2, checks: [['node', ['-e', overlapCheck]]] } });
  try {
    const a = w.issue({ title: 'Change a', labels: ['agent:implement'] });
    const b = w.issue({ title: 'Change a again', labels: ['agent:implement'] });
    for (const n of [a, b]) w.script(n, [gate(90), implement({ 'src/a.js': `export const a = ${n + 1};\n` }, 'Change a'), clean]);
    const f = w.start();
    await w.until(() => /waits for a free check slot/.test(f.output()), 60000, 'one issue to wait for the other\'s checks');
    writeFileSync(join(w.runDir, 'check-go'), '');
    await w.until(() => settled(w, a, 'agent:done')() && settled(w, b, 'agent:done')(), 60000, 'both issues to reach agent:done');
    assert.match(f.output(), /#\d+ +│ waits for a free check slot \(1 at a time\)/);
    f.signal('SIGINT'); await f.exited;
  } finally { w.close(); }
});
