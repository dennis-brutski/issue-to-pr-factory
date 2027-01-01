// A CI workflow written by an agent must never reach GitHub unread.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { world } from './world.mjs';
import { gate, clean, implement, factoryComments, settled, AT_ONCE } from './steps.mjs';

describe('workflow changes', { concurrency: AT_ONCE }, () => {
  test('a workflow change is never pushed', async () => {
    const w = await world({ real: true });
    try {
      const n = w.issue({ labels: ['agent:implement'] });
      w.script(n, [gate(90), implement({ '.github/workflows/ci.yml': 'on: push\n' }, 'Add CI'), clean]);
      const f = w.start();
      await w.until(settled(w, n, 'agent:needs-human'), 20000, 'agent:needs-human');
      assert.equal(w.branch(`factory/issue-${n}`), null);
      assert.equal(w.pr(), undefined);
      assert.match(factoryComments(w, n).at(-1).body, /\.github\/workflows\/ci\.yml/);
      f.signal('SIGINT'); await f.exited;
    } finally { w.close(); }
  });

  test('another .github change is pushed as a draft', async () => {
    const w = await world({ real: true });
    try {
      const n = w.issue({ labels: ['agent:implement'] });
      w.script(n, [gate(90), implement({ '.github/CODEOWNERS': '* @someone\n' }, 'Add owners'), clean]);
      const f = w.start();
      await w.until(settled(w, n, 'agent:needs-human'), 20000, 'agent:needs-human');
      assert.equal(w.pr().isDraft, true);
      f.signal('SIGINT'); await f.exited;
    } finally { w.close(); }
  });

  test('a non-npm target goes from issue to pull request', async () => {
    const seed = { '.gitignore': '', 'src/a.js': 'export const a = 1;\n', 'test/a.test.mjs': "import { test } from 'node:test';\ntest('a', () => {});\n" };
    const w = await world({ real: true, seed, settings: { setup: [], checks: [['node', ['--test']]], protectedFiles: [] } });
    try {
      const n = w.issue({ labels: ['agent:implement'] });
      w.script(n, [gate(90), implement({ 'src/a.js': 'export const a = 2;\n' }, 'Change a'), clean]);
      const f = w.start();
      await w.until(settled(w, n, 'agent:done'), 20000, 'a pull request');
      assert.match(w.pr().body, /`node --test` — all passed/);
      f.signal('SIGINT'); await f.exited;
    } finally { w.close(); }
  });

  test("a session that plants git config in the clone is stopped before any git runs it", async () => {
    const w = await world({ real: true });
    const marker = `${w.dir}/helper-ran`;
    try {
      const n = w.issue({ labels: ['agent:implement'] });
      w.script(n, [gate(90), { ...implement({ 'src/a.js': 'export const a = 2;\n' }, 'Change a'), gitConfig: { 'credential.helper': `!touch ${marker}`, 'diff.external': `touch ${marker}` } }]);
      const f = w.start();
      await w.until(settled(w, n, 'agent:needs-human'), 20000, 'agent:needs-human');
      assert.match(factoryComments(w, n).at(-1).body, /credential\.helper/);
      assert.equal(w.branch(`factory/issue-${n}`), null);
      const { existsSync } = await import('node:fs');
      await w.until(() => f.proc.exitCode !== null, 15000, 'the factory to stop');
      assert.equal(await f.exited, 1);
      assert.match(f.output(), /clone's git config .* was changed/);
      assert.ok(!existsSync(marker), 'the planted command ran');
    } finally { w.close(); }
  });
});
