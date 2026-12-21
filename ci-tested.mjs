#!/usr/bin/env node
// Decides whether a push to main may skip its checks: it may when the pull request run of the
// pushed commit already tested the very same code (the same git tree). When unsure, run them.
// CI runs it: node ci-tested.mjs "$GITHUB_SHA" "$GITHUB_REPOSITORY" >> "$GITHUB_OUTPUT"
// It prints skip=true|false and branches=<the pull request run's coverage, only when skipping>.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isCoverageNumber } from './badge.mjs';

const TREE_ID = /^[0-9a-f]{40}([0-9a-f]{24})?$/; // SHA-1 or SHA-256

/**
 * Whether main may skip its checks because a pull request run already tested this code.
 * @param {{ pr: object | null, run: { conclusion: string } | null, testedTree?: string, pushedTree?: string }} what
 *   the merged pull request, its latest successful CI run, the tree that run tested and the pushed commit's tree
 * @returns {boolean} true only when the run succeeded and both trees are the same valid tree id
 */
export function skipDecision({ pr, run, testedTree, pushedTree }) {
  if (!pr || run?.conclusion !== 'success') return false;
  return typeof testedTree === 'string' && TREE_ID.test(testedTree) && testedTree === pushedTree;
}

/**
 * Look up the pull request of a pushed commit and the tree its CI run tested, and decide.
 * Calls gh and git through exec; downloads the run's ci-tested artifact into dir.
 * @param {{ sha: string, repo: string, exec: (cmd: string, args: string[]) => string, dir: string }} where
 * @returns {{ skip: boolean, branches: string }} branches is the run's coverage number when skipping, else ''
 */
export function lookUp({ sha, repo, exec, dir }) {
  const none = { skip: false, branches: '' };
  try {
    const pulls = JSON.parse(exec('gh', ['api', `repos/${repo}/commits/${sha}/pulls`]));
    const pr = pulls.find((p) => p.merge_commit_sha === sha) ?? null;
    if (!pr) return none;
    const query = `event=pull_request&status=success&head_sha=${pr.head.sha}&per_page=1`;
    const run = JSON.parse(exec('gh', ['api', `repos/${repo}/actions/workflows/ci.yml/runs?${query}`])).workflow_runs[0] ?? null;
    if (!run) return none;
    exec('gh', ['run', 'download', String(run.id), '-R', repo, '-n', 'ci-tested', '-D', dir]);
    const tested = JSON.parse(readFileSync(join(dir, 'ci-tested.json'), 'utf8'));
    const pushedTree = exec('git', ['rev-parse', `${sha}^{tree}`]).trim();
    if (!skipDecision({ pr, run, testedTree: tested.tree, pushedTree })) return none;
    return { skip: true, branches: isCoverageNumber(tested.branches) ? tested.branches : '' };
  } catch (e) {
    console.error(`cannot tell whether this code was tested, so the checks run: ${e.message}`);
    return none;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [sha = '', repo = ''] = process.argv.slice(2);
  const exec = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  const dir = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), 'ci-tested-'));
  const { skip, branches } = lookUp({ sha, repo, exec, dir });
  process.stdout.write(`skip=${skip}\nbranches=${branches}\n`);
}
