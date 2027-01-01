// The fake claude knows a session by the marker on the prompt's first line and the issue
// by its worktree folder, so rewording a prompt heading does not break the behaviour tests.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { run } from '../../lib/exec.mjs';
import { runAgent } from '../../lib/agent.mjs';
import { renderPrompt } from '../../lib/prompts.mjs';
import { config } from '../../config.mjs';
import { FAKES_BIN } from './world.mjs';
import { sessionOf } from './fakes/session.mjs';
import { tempDir } from '../fakes/tmp.mjs';
import { spawnSync } from 'node:child_process';
import { claude } from './fakes/claude.mjs';

const SESSIONS = ['gate', 'implement', 'review', 'fix', 'rework', 'merge', 'explore'];
const vars = { number: 7, branch: 'factory/issue-7', base: 'main', title: 'T', body: 'B', comments: 'C', findings: 'F', baseSha: 'b'.repeat(40) };
const reword = (prompt) => prompt.replace(/^# .*$/m, '# Something else entirely');

test('every session prompt starts with its marker', () => {
  for (const name of SESSIONS) {
    const first = readFileSync(new URL(`../../prompts/${name}.md`, import.meta.url), 'utf8').split('\n')[0];
    assert.equal(first, `<!-- session: ${name} -->`, name);
  }
});

test('the fake finds each session by its marker even when the heading is reworded', () => {
  for (const name of SESSIONS) {
    const prompt = reword(renderPrompt(name, vars));
    assert.doesNotMatch(prompt, /#7/, `${name}: the issue number must come from the folder`);
    assert.deepEqual(sessionOf(prompt, '/runs/t/worktrees/issue-42'), { session: name, issue: 42 }, name);
  }
});

test('a prompt without a marker or known heading is unknown', () =>
  assert.equal(sessionOf('# Do something\n', '/runs/t/worktrees/issue-1').session, null));

test('a reworded prompt runs through the fake claude', async () => {
  const root = tempDir('fake-claude-marker-'), dir = join(root, 'worktrees', 'issue-9');
  mkdirSync(dir, { recursive: true });
  await run('git', ['init', '-q', dir]);
  const script = join(root, 'script.json'), log = join(root, 'log.jsonl');
  const output = { verdict: 'clean', findings: [] };
  writeFileSync(script, JSON.stringify({ 9: [{ session: 'review', output }] }));
  writeFileSync(log, '');
  if (!process.env.PATH.startsWith(FAKES_BIN)) process.env.PATH = `${FAKES_BIN}:${process.env.PATH}`;
  const prompt = reword(renderPrompt('review', { ...vars, number: 9, branch: 'factory/issue-9' }));
  const cfg = { ...config, maxTurns: 1, sessionTimeoutMin: 1 };
  const r = await runAgent({ cwd: dir, prompt, schema: { type: 'object' }, cfg, env: { FAKE_CLAUDE_SCRIPT: script, FAKE_CLAUDE_LOG: log } });
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual(r.output, output);
  const [call] = readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual([call.issue, call.session], [9, 'review']);
});

test('the fake writes a stream like the real CLI: its steps reach onStep and the result line counts', async () => {
  const root = tempDir('fake-claude-stream-'), dir = join(root, 'worktrees', 'issue-9');
  mkdirSync(dir, { recursive: true });
  await run('git', ['init', '-q', dir]);
  const script = join(root, 'script.json'), log = join(root, 'log.jsonl'), logFile = join(root, 'logs', 's.json');
  const output = { verdict: 'clean', findings: [] };
  writeFileSync(script, JSON.stringify({ 9: [{ session: 'review', output, commands: ['npm test', 'npm run lint'] }] }));
  writeFileSync(log, '');
  if (!process.env.PATH.startsWith(FAKES_BIN)) process.env.PATH = `${FAKES_BIN}:${process.env.PATH}`;
  const steps = [];
  const cfg = { ...config, maxTurns: 1, sessionTimeoutMin: 1 };
  const r = await runAgent({ cwd: dir, prompt: renderPrompt('review', { ...vars, number: 9 }), schema: { type: 'object' }, cfg, logFile,
    env: { FAKE_CLAUDE_SCRIPT: script, FAKE_CLAUDE_LOG: log }, onStep: (s) => steps.push(s) });
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual(r.output, output);
  assert.deepEqual(steps, ['🧠 thinking', '⚙ npm test', '🧠 thinking', '⚙ npm run lint']);
  const lines = readFileSync(logFile, 'utf8').split('\n--- stderr ---')[0].split('\n');
  assert.equal(JSON.parse(lines[0]).subtype, 'init');
  assert.equal(JSON.parse(lines.at(-1)).type, 'result');
});

describe('the fake claude called as a function', () => {
  const PROMPT = '<!-- session: implement -->\n# Implement\n';
  // A git repo in an issue's worktree folder, and the script with that issue's steps.
  const setUp = async (...steps) => {
    const root = tempDir('fake-claude-call-'), cwd = join(root, 'worktrees', 'issue-9');
    mkdirSync(cwd, { recursive: true });
    await run('git', ['init', '-q', cwd]);
    const script = join(root, 'script.json'), log = join(root, 'log.jsonl');
    writeFileSync(script, JSON.stringify({ 9: steps }));
    writeFileSync(log, '');
    const env = { PATH: process.env.PATH, FAKE_CLAUDE_SCRIPT: script, FAKE_CLAUDE_LOG: log,
      GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' };
    return { cwd, script, log, env };
  };
  // Starts a call; out fills as it writes, code comes when it ends.
  const start = ({ cwd, env }, { argv = ['-p'], stdin = PROMPT, signal = undefined, onWrite = () => {} } = {}) => {
    const out = { stdout: '', stderr: '' };
    const code = claude({ argv, env, cwd, stdin, signal,
      stdout: { write: (t) => { out.stdout += t; onWrite(); } }, stderr: { write: (t) => { out.stderr += t; } } });
    return { out, code };
  };
  const asFunction = async (w, opts) => { const c = start(w, opts); const code = await c.code; return { code, ...c.out }; };
  const asProgram = ({ cwd, env }, { argv = ['-p'], stdin = PROMPT } = {}) => {
    const r = spawnSync(join(FAKES_BIN, 'claude'), argv, { input: stdin, encoding: 'utf8', cwd, env });
    return { code: r.status, stdout: r.stdout, stderr: r.stderr };
  };

  const output = { status: 'complete' };
  for (const { name, steps = [], opts, noEnv, code } of [
    { name: 'the version', opts: { argv: ['--version'] }, code: 0 },
    { name: 'a session with commands', steps: [{ session: 'implement', output, commands: ['npm test', 'git status'] }], code: 0 },
    { name: 'a session that says what it used', steps: [{ session: 'implement', output, result: { num_turns: 3 } }], code: 0 },
    { name: 'a commit', steps: [{ session: 'implement', output, write: { 'src/a.js': 'a\n' }, commit: 'Add a' }], code: 0 },
    { name: 'an unknown prompt', opts: { stdin: 'Hello\n' }, code: 1 },
    { name: 'no step for the issue', code: 1 },
    { name: 'another session than the script says', steps: [{ session: 'review', output }], code: 1 },
    { name: 'no script named', noEnv: true, code: 1 },
  ]) test(`as a program and as a function, the same answer: ${name}`, async () => {
    const w = await setUp(...steps);
    if (noEnv) delete w.env.FAKE_CLAUDE_SCRIPT;
    const before = readFileSync(w.script, 'utf8');
    const program = asProgram(w, opts), scriptAfter = readFileSync(w.script, 'utf8');
    // The same folder again, as it was: the init line names it.
    writeFileSync(w.script, before);
    rmSync(w.cwd, { recursive: true });
    await run('git', ['init', '-q', w.cwd]);
    const called = await asFunction(w, opts);
    assert.deepEqual(called, program);
    assert.equal(called.code, code);
    assert.equal(readFileSync(w.script, 'utf8'), scriptAfter);
    const calls = readFileSync(w.log, 'utf8').split('\n').filter(Boolean).map((l) => { const { pid, at, ...call } = JSON.parse(l); return call; });
    assert.deepEqual(calls.slice(calls.length / 2), calls.slice(0, calls.length / 2));
    assert.equal(existsSync(`${w.script}.lock`), false);
  });

  test('a stopped hang writes nothing more, and the next call gets the lock at once', async () => {
    const w = await setUp({ session: 'implement', output, hang: true }, { session: 'implement', output });
    const stop = new AbortController();
    const hung = start(w, { signal: stop.signal });
    await Promise.race([hung.code, new Promise((r) => setTimeout(r, 100))]); // by now it hangs, or has failed
    const before = hung.out.stdout;
    stop.abort();
    assert.equal(await hung.code, null);
    assert.equal(existsSync(`${w.script}.lock`), false);
    const next = await asFunction(w);
    assert.equal(next.code, 0);
    assert.match(next.stdout, /"type":"result"/);
    assert.deepEqual(hung.out, { stdout: before, stderr: '' });
  });

  test('a call stopped in its delayMs gives no result line', async () => {
    const w = await setUp({ session: 'implement', output, delayMs: 60_000 });
    const stop = new AbortController();
    const slow = start(w, { signal: stop.signal, onWrite: () => setTimeout(() => stop.abort(), 20) });
    assert.equal(await slow.code, null);
    assert.doesNotMatch(slow.out.stdout, /"type":"result"/);
  });

  test('a session with waitFor ends once the file is there, not before', async () => {
    const w = await setUp({ session: 'implement', output });
    const go = join(w.cwd, 'go');
    writeFileSync(w.script, JSON.stringify({ 9: [{ session: 'implement', output, waitFor: go }] }));
    const held = start(w);
    assert.equal(await Promise.race([held.code, new Promise((r) => setTimeout(r, 300, 'still at work'))]), 'still at work');
    assert.doesNotMatch(held.out.stdout, /"type":"result"/);
    writeFileSync(go, '');
    assert.equal(await held.code, 0);
    assert.match(held.out.stdout, /"type":"result"/);
  });

  test('a call stopped in its waitFor gives no result line', async () => {
    const w = await setUp({ session: 'implement', output, waitFor: '/no/such/file' });
    const stop = new AbortController();
    const held = start(w, { signal: stop.signal, onWrite: () => setTimeout(() => stop.abort(), 20) });
    assert.equal(await held.code, null);
    assert.doesNotMatch(held.out.stdout, /"type":"result"/);
  });

  test('a call stopped while it waits for the lock takes no step and leaves the holder\'s lock', async () => {
    const w = await setUp({ session: 'implement', output });
    const before = readFileSync(w.script, 'utf8'), stop = new AbortController();
    writeFileSync(`${w.script}.lock`, String(process.pid));
    setTimeout(() => stop.abort(), 50);
    assert.deepEqual(await asFunction(w, { signal: stop.signal }), { code: null, stdout: '', stderr: '' });
    assert.equal(readFileSync(w.script, 'utf8'), before);
    assert.equal(existsSync(`${w.script}.lock`), true);
  });

  test('committerDate dates the commits of its own call only', async () => {
    const commit = (name, more = {}) => ({ session: 'implement', output, write: { [name]: 'x\n' }, commit: name, ...more });
    const w = await setUp(commit('a', { committerDate: '2020-01-02T03:04:05Z' }), commit('b'));
    const was = process.env.GIT_COMMITTER_DATE;
    assert.equal((await asFunction(w)).code, 0);
    assert.equal(process.env.GIT_COMMITTER_DATE, was);
    assert.equal('GIT_COMMITTER_DATE' in w.env, false);
    assert.equal((await asFunction(w)).code, 0);
    const years = (await run('git', ['-C', w.cwd, 'log', '--format=%cd', '--date=format:%Y'])).stdout.trim().split('\n');
    assert.equal(years[1], '2020');
    assert.notEqual(years[0], '2020');
  });

  test('a git command that fails rejects the call, with git\'s message on the call\'s stderr', async () => {
    const w = await setUp({ session: 'implement', output, git: [['no-such-command']] });
    const call = start(w);
    await assert.rejects(call.code, /Command failed: git no-such-command/);
    assert.match(call.out.stderr, /not a git command/);
  });
});
