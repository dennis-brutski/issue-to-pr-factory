// With testFiles set, the branch's new and changed tests also run on the base's code. One that passes there
// says nothing about the change: the pull request notes it.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { world } from './world.mjs';
import { clean, gate, implement, settled, AT_ONCE } from './steps.mjs';

const testFiles = [['node', ['--test', '{files}']]];
const NOTE = /## Tests that pass without the change\n\n.+\n\n- `test\/b\.test\.js`\n/;
const testOf = (assertion) => `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { a } from '../src/a.js';\ntest('b', () => { ${assertion}; });\n`;

async function run(settings, testFile) {
  const w = await world({ settings });
  try {
    const n = w.issue({ labels: ['agent:implement'] });
    w.script(n, [gate(90), implement({ 'src/a.js': 'export const a = 2;\n', 'test/b.test.js': testFile }, 'Change a'), clean]);
    const f = w.start();
    await w.until(settled(w, n, 'agent:done'), 30000, 'agent:done');
    f.signal('SIGINT'); await f.exited;
    return { body: w.pr().body, draft: w.pr().isDraft };
  } finally { w.close(); }
}

describe('tests that pass without the change', { concurrency: AT_ONCE }, () => {
  test('a branch adding a test that passes on the base gets the note, and the pull request stays ready', async () => {
    const { body, draft } = await run({ testFiles }, testOf("assert.equal(typeof a, 'number')"));
    assert.match(body, NOTE);
    assert.equal(draft, false);
  });

  test('a branch adding a test that fails on the base gets no note', async () => {
    const { body } = await run({ testFiles }, testOf('assert.equal(a, 2)'));
    assert.doesNotMatch(body, /Tests that pass without the change/);
  });

  test('without testFiles the pull request has no such section', async () => {
    const { body } = await run({}, testOf("assert.equal(typeof a, 'number')"));
    assert.doesNotMatch(body, /Tests that pass without the change/);
  });

  test('a factory killed during the tests on the base puts the branch back on the next start, without a commit for it', async () => {
    const w = await world({ settings: { testFiles } });
    try {
      const n = w.issue({ labels: ['agent:implement'] });
      // On the base the test says it runs and waits long enough to be killed; on the branch it passes at once.
      const slow = `import { writeFileSync } from 'node:fs';\n${testOf("if (a === 1) { writeFileSync('running.txt', ''); await new Promise((r) => setTimeout(r, 60_000)); }").replace("'b', ()", "'b', async ()")}`;
      w.script(n, [gate(90), implement({ 'src/a.js': 'export const a = 2;\n', 'test/b.test.js': slow }, 'Change a'), clean]);
      let f = w.start();
      const dir = join(w.runDir, 'worktrees', `issue-${n}`), file = join(dir, 'src/a.js');
      await w.until(() => existsSync(join(dir, 'running.txt')), 30000, 'the test to run on the base');
      f.signal('SIGINT');
      await w.until(() => f.output().includes('Ctrl-C again'), 5000, 'the first Ctrl-C');
      f.signal('SIGINT');
      assert.equal(await f.exited, 130);
      assert.match(readFileSync(file, 'utf8'), /a = 1/, "the stop left the base's code");

      // The second run changes the test, so that it does not wait again.
      w.script(n, [implement({ 'test/b.test.js': testOf('assert.equal(a, 2)') }, 'Change the test'), clean]);
      f = w.start();
      await w.until(settled(w, n, 'agent:done'), 30000, 'a pull request after restart');
      assert.match(f.output(), new RegExp(`#${n} +│ put the branch back after a stop during the tests on the base`));
      assert.deepEqual(w.branch(`factory/issue-${n}`)?.subjects, ['Change a', 'Change the test']);
      f.signal('SIGINT'); await f.exited;
    } finally { w.close(); }
  });
});
