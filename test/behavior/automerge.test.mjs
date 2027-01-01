// A target with autoMerge on: a simple, cleanly reviewed issue ends handed to GitHub's auto-merge.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, rmSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { world } from './world.mjs';
import { clean, implement, factoryComments, settled, polls, AT_ONCE } from './steps.mjs';
import { tempDir } from '../fakes/tmp.mjs';

const simpleGate = { session: 'gate', output: { confidence: 90, questions: [], difficulty: 'simple', files: ['src/a.js'] } };

// Auto-merge needs held-out checks and testFiles; the held-out checks pass, kept in the factory's home folder, outside the world's run folder.
function heldOut() {
  const home = tempDir('factory-home-'), dir = join(home, 'held-out');
  mkdirSync(dir);
  writeFileSync(join(dir, 'ok.test.mjs'), "import { test } from 'node:test';\ntest('held out', () => {});\n");
  return { dir, home, settings: { heldOutDir: dir, heldOutChecks: [['node', ['--test', '{heldOut}/ok.test.mjs']]], testFiles: [['node', ['--test', '{files}']]] } };
}

describe('auto-merge', { concurrency: AT_ONCE }, () => {
  test('a simple issue on an autoMerge target is handed to auto-merge', async () => {
    const held = heldOut();
    const w = await world({ real: true, home: held.home, settings: { autoMerge: true, ...held.settings } });
    try {
      const n = w.issue({ labels: ['agent:implement'] });
      w.script(n, [simpleGate, implement({ 'src/a.js': 'export const a = 2;\n' }, 'Change a'), clean]);
      const f = w.start();
      await w.until(settled(w, n, 'agent:done'), 20000, 'agent:done without agent:in-progress');
      const pr = w.pr();
      const merges = w.state().calls.filter((c) => c[0] === 'pr' && c[1] === 'merge');
      assert.deepEqual(merges, [['pr', 'merge', String(pr.number), '--repo', 'dennis-brutski/demo', '--squash', '--auto']]);
      assert.equal(pr.autoMerge, 'squash');
      assert.ok(factoryComments(w, n).some((c) => c.body.startsWith('🏭 **Auto-merge**\n')));
      await w.until(() => /handed to auto-merge/.test(f.output()), 5000, 'the log line');
      f.signal('SIGINT'); await f.exited;
    } finally { w.close(); rmSync(held.dir, { recursive: true, force: true }); }
  });

  // The run's auto-merge step in its steps.jsonl, which the cockpit's History shows.
  const autoMergeSteps = (w, n) => readFileSync(join(w.runDir, 'logs', `issue-${n}`, 'steps.jsonl'), 'utf8').trim().split('\n')
    .map((l) => JSON.parse(l)).filter((s) => s.step === 'auto-merge');

  test('an implement run handed to auto-merge records it as a step for the cockpit', async () => {
    const held = heldOut();
    const w = await world({ real: true, home: held.home, settings: { autoMerge: true, ...held.settings } });
    try {
      const n = w.issue({ labels: ['agent:implement'] });
      w.script(n, [simpleGate, implement({ 'src/a.js': 'export const a = 2;\n' }, 'Change a'), clean]);
      const f = w.start();
      await w.until(settled(w, n, 'agent:done'), 20000, 'agent:done without agent:in-progress');
      assert.deepEqual(autoMergeSteps(w, n).map((s) => [s.ok, s.result]), [[true, 'handed to auto-merge']]);
      f.signal('SIGINT'); await f.exited;
    } finally { w.close(); rmSync(held.dir, { recursive: true, force: true }); }
  });

  test('an implement run without autoMerge records that it is off in the settings', async () => {
    const w = await world();
    try {
      const n = w.issue({ labels: ['agent:implement'] });
      w.script(n, [simpleGate, implement({ 'src/a.js': 'export const a = 2;\n' }, 'Change a'), clean]);
      const f = w.start();
      await w.until(settled(w, n, 'agent:done'), 20000, 'agent:done without agent:in-progress');
      assert.deepEqual(autoMergeSteps(w, n).map((s) => [s.ok, s.result]), [[true, 'off in the settings']]);
      f.signal('SIGINT'); await f.exited;
    } finally { w.close(); }
  });

  test('without autoMerge the same issue is not merged', async () => {
    const w = await world();
    try {
      const n = w.issue({ labels: ['agent:implement'] });
      w.script(n, [simpleGate, implement({ 'src/a.js': 'export const a = 2;\n' }, 'Change a'), clean]);
      const f = w.start();
      await w.until(settled(w, n, 'agent:done'), 20000, 'agent:done without agent:in-progress');
      assert.ok(!w.state().calls.some((c) => c[0] === 'pr' && (c[1] === 'merge' || c[1] === 'view')));
      f.signal('SIGINT'); await f.exited;
    } finally { w.close(); }
  });

  test('an auto-merged pull request whose CI fails ends with auto-merge off, the comment and agent:needs-human', async () => {
    const held = heldOut();
    const w = await world({ real: true, home: held.home, settings: { autoMerge: true, ...held.settings } });
    try {
      const n = w.issue({ labels: ['agent:implement'] });
      w.script(n, [simpleGate, implement({ 'src/a.js': 'export const a = 2;\n' }, 'Change a'), clean]);
      const f = w.start();
      await w.until(settled(w, n, 'agent:done'), 20000, 'agent:done without agent:in-progress');
      const pr = w.pr();
      assert.equal(pr.autoMerge, 'squash');
      const run = 'https://github.com/dennis-brutski/demo/actions/runs/7';
      w.ci(pr.number, 'FAILURE', run);
      await w.until(() => w.item(pr.number).labels.includes('agent:needs-human'), 10000, 'agent:needs-human on the pull request');
      await w.until(() => /parked: CI failed on .*; auto-merge is off/.test(f.output()), 5000, 'the parked line');
      const seen = polls(f);
      await w.until(() => polls(f) >= seen + 2, 5000, 'two more polls');
      const after = w.item(pr.number);
      assert.equal(after.autoMerge, undefined);
      const stops = factoryComments(w, pr.number).filter((c) => c.body.startsWith('🏭 **Factory stopped (CI).**'));
      assert.equal(stops.length, 1, 'commented once');
      assert.ok(stops[0].body.includes(run) && stops[0].body.includes('agent:review'), stops[0].body);
      assert.equal(w.state().calls.filter((c) => c[0] === 'pr' && c[1] === 'merge' && c.includes('--disable-auto')).length, 1);
      f.signal('SIGINT'); await f.exited;
    } finally { w.close(); rmSync(held.dir, { recursive: true, force: true }); }
  });

  test('once GitHub merges the auto-merged pull request, the factory says so on it once', async () => {
    const held = heldOut();
    const w = await world({ real: true, home: held.home, settings: { autoMerge: true, ...held.settings } });
    try {
      const n = w.issue({ labels: ['agent:implement'] });
      w.script(n, [simpleGate, implement({ 'src/a.js': 'export const a = 2;\n' }, 'Change a'), clean]);
      const f = w.start();
      await w.until(settled(w, n, 'agent:done'), 20000, 'agent:done without agent:in-progress');
      const pr = w.pr();
      w.merge(pr.number);
      const said = () => factoryComments(w, pr.number).filter((c) => c.body.startsWith('🏭 **Merged by auto-merge**\n\nMerged as merge'));
      await w.until(() => said().length === 1, 10000, 'the merged comment');
      await w.until(() => /│ merged by auto-merge as merge\w+/.test(f.output()), 5000, 'the merged line');
      const seen = polls(f);
      await w.until(() => polls(f) >= seen + 2, 5000, 'two more polls');
      assert.equal(said().length, 1, 'commented once');
      f.signal('SIGINT'); await f.exited;
    } finally { w.close(); rmSync(held.dir, { recursive: true, force: true }); }
  });

  test('a factory pull request merged by hand gets no merged comment', async () => {
    const w = await world();
    try {
      const n = w.issue({ labels: ['agent:implement'] });
      w.script(n, [simpleGate, implement({ 'src/a.js': 'export const a = 2;\n' }, 'Change a'), clean]);
      const f = w.start();
      await w.until(settled(w, n, 'agent:done'), 20000, 'agent:done without agent:in-progress');
      const pr = w.pr();
      w.merge(pr.number);
      const seen = polls(f);
      await w.until(() => polls(f) >= seen + 2, 5000, 'two more polls');
      assert.ok(w.state().calls.some((c) => c[0] === 'pr' && c[1] === 'list' && c.includes('merged')), 'it looked');
      assert.ok(!factoryComments(w, pr.number).some((c) => c.body.includes('Merged by auto-merge')));
      f.signal('SIGINT'); await f.exited;
    } finally { w.close(); }
  });
});
