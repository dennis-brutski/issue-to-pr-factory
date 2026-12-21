import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lookUp, skipDecision } from '../ci-tested.mjs';
import { tempDir } from './fakes/tmp.mjs';

const script = fileURLToPath(new URL('../ci-tested.mjs', import.meta.url));
const TREE = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const SHA = 'c'.repeat(40);
const pr = { number: 7, merge_commit_sha: SHA, head: { sha: 'd'.repeat(40) } };
const run = { id: 42, conclusion: 'success' };

test('the same tree as the pull request run tested: skip', () => {
  assert.equal(skipDecision({ pr, run, testedTree: TREE, pushedTree: TREE }), true);
});

test('a different tree: run the checks', () => {
  assert.equal(skipDecision({ pr, run, testedTree: OTHER, pushedTree: TREE }), false);
});

test('no successful run: run the checks', () => {
  assert.equal(skipDecision({ pr, run: null, testedTree: TREE, pushedTree: TREE }), false);
});

test('a failed run: run the checks', () => {
  assert.equal(skipDecision({ pr, run: { ...run, conclusion: 'failure' }, testedTree: TREE, pushedTree: TREE }), false);
});

test('no pull request: run the checks', () => {
  assert.equal(skipDecision({ pr: null, run, testedTree: TREE, pushedTree: TREE }), false);
});

test('no tested tree, or one that is not a tree id: run the checks', () => {
  assert.equal(skipDecision({ pr, run, testedTree: undefined, pushedTree: undefined }), false);
  assert.equal(skipDecision({ pr, run, testedTree: '', pushedTree: '' }), false);
  assert.equal(skipDecision({ pr, run, testedTree: 'x\nskip=true', pushedTree: 'x\nskip=true' }), false);
});

/**
 * A fake exec for gh and git, answering as GitHub and the checkout would.
 * @param {{ pulls?: object[], runs?: object[], artifact?: object | null, tree?: string }} [answers]
 *   artifact is written on download; null means the run has none
 */
function fakeExec({ pulls = [pr], runs = [run], artifact = { tree: TREE, branches: '98.76' }, tree = TREE } = {}) {
  const calls = [];
  const exec = (cmd, args) => {
    calls.push([cmd, ...args]);
    const line = args.join(' ');
    if (cmd === 'git' && line === `rev-parse ${SHA}^{tree}`) return `${tree}\n`;
    if (cmd !== 'gh') throw new Error(`unknown command ${cmd}`);
    if (line === `api repos/o/r/commits/${SHA}/pulls`) return JSON.stringify(pulls);
    if (line === `api repos/o/r/actions/workflows/ci.yml/runs?event=pull_request&status=success&head_sha=${pr.head.sha}&per_page=1`) {
      return JSON.stringify({ workflow_runs: runs });
    }
    if (args[0] === 'run' && args[1] === 'download') {
      assert.deepEqual(args.slice(2, 8), ['42', '-R', 'o/r', '-n', 'ci-tested', '-D']);
      if (artifact === null) throw new Error('no artifact');
      writeFileSync(join(args[8], 'ci-tested.json'), JSON.stringify(artifact));
      return '';
    }
    throw new Error(`unknown gh call: ${line}`);
  };
  return { exec, calls };
}
const look = (answers) => lookUp({ sha: SHA, repo: 'o/r', exec: fakeExec(answers).exec, dir: tempDir('ci-tested-') });
const downloads = (answers) => {
  const { exec, calls } = fakeExec(answers);
  lookUp({ sha: SHA, repo: 'o/r', exec, dir: tempDir('ci-tested-') });
  return calls.filter(([cmd, sub, verb]) => cmd === 'gh' && sub === 'run' && verb === 'download').length;
};

test('look up: the pull request run tested this tree, so skip and pass on its coverage', () => {
  assert.deepEqual(look(), { skip: true, branches: '98.76' });
  assert.equal(downloads(), 1);
});

test('look up: main moved on, so the tree differs and the checks run', () => {
  assert.deepEqual(look({ tree: OTHER }), { skip: false, branches: '' });
});

test('look up: a commit without a merged pull request runs the checks', () => {
  assert.deepEqual(look({ pulls: [] }), { skip: false, branches: '' });
  assert.deepEqual(look({ pulls: [{ ...pr, merge_commit_sha: OTHER }] }), { skip: false, branches: '' });
  assert.equal(downloads({ pulls: [] }), 0);
});

test('look up: no successful pull request run runs the checks', () => {
  assert.deepEqual(look({ runs: [] }), { skip: false, branches: '' });
  assert.equal(downloads({ runs: [] }), 0);
});

test('look up: a run without the artifact runs the checks', () => {
  assert.deepEqual(look({ artifact: null }), { skip: false, branches: '' });
  assert.deepEqual(look({ artifact: { branches: '98.76' } }), { skip: false, branches: '' });
});

test('look up: a coverage number that is not a number is dropped, the skip stays', () => {
  assert.deepEqual(look({ artifact: { tree: TREE, branches: '1\nskip=false' } }), { skip: true, branches: '' });
  assert.deepEqual(look({ artifact: { tree: TREE } }), { skip: true, branches: '' });
});

test('look up: bad JSON from gh runs the checks', () => {
  const exec = () => 'not json';
  assert.deepEqual(lookUp({ sha: SHA, repo: 'o/r', exec, dir: tempDir('ci-tested-') }), { skip: false, branches: '' });
});

test('run as a script without gh, it says skip=false and does not fail', () => {
  const r = spawnSync(process.execPath, [script, SHA, 'o/r'], { encoding: 'utf8', env: { PATH: tempDir('ci-tested-path-'), TMPDIR: tempDir('ci-tested-tmp-') } });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, 'skip=false\nbranches=\n');
});
