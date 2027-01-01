// A fake `claude -p` for behaviour tests. It follows a script (FAKE_CLAUDE_SCRIPT,
// { "<issue>": [step, …] }, consumed in order), logs every call (FAKE_CLAUDE_LOG,
// JSON lines) and answers like the real CLI's --output-format json.
// bin/claude runs it as a program; a test can call claude() in its own process.
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync, rmSync, chmodSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { spawnSync } from 'node:child_process';
import { sessionOf } from './session.mjs';
import { answer, Exit, waitForLock } from './lock.mjs';

/**
 * Answer one claude call: takes the issue's next step from the script, under its lock, and does in cwd what it says.
 * Rejects when a git command of the step fails.
 * @param {import('./lock.mjs').FakeCall} call
 * @returns {Promise<number | null>} the exit code; null when the signal stopped the call
 */
export const claude = (call) => answer(call, async ({ argv, env, cwd, stdin, stdout, stderr, signal }) => {
  const die = (msg) => { stderr.write(`fake claude: ${msg}\n`); throw new Exit(1); };
  if (argv.includes('--version')) { stdout.write('fake 0.0.0\n'); return 0; }

  const prompt = stdin();
  const { session, issue } = sessionOf(prompt, cwd);
  if (!session) die(`unknown prompt: ${prompt.split('\n')[0]}`);

  if (!env.FAKE_CLAUDE_SCRIPT || !env.FAKE_CLAUDE_LOG) die('FAKE_CLAUDE_SCRIPT and FAKE_CLAUDE_LOG must be set');
  const scriptFile = resolve(cwd, env.FAKE_CLAUDE_SCRIPT), logFile = resolve(cwd, env.FAKE_CLAUDE_LOG);
  const at = Date.now();
  appendFileSync(logFile, `${JSON.stringify({ issue, session, cwd, prompt, args: argv, hadNodeModules: existsSync(join(cwd, 'node_modules')), pid: process.pid, anthropicBaseUrl: env.ANTHROPIC_BASE_URL ?? null, at })}\n`);

  // One reader and writer at a time: parallel runs share the script file. A call that dies frees the lock;
  // a killed one leaves it, and the next world.start clears it (fakes/lock.mjs).
  const lock = `${scriptFile}.lock`;
  try { await waitForLock(lock, 120_000, signal); } catch (e) { die(`cannot lock the script: ${e.message}`); }
  let step;
  try { // no await in here: see waitForLock
    const script = JSON.parse(readFileSync(scriptFile, 'utf8'));
    step = (script[issue] ?? []).shift();
    if (!step || step.session !== session) die(`expected ${step?.session ?? 'nothing'} for #${issue}, got ${session}`);
    writeFileSync(scriptFile, JSON.stringify(script));
  } finally { rmSync(lock, { force: true }); }
  // The stream the real CLI writes with --output-format stream-json --verbose: an init line, the tool calls, the result line last.
  const event = (e) => stdout.write(`${JSON.stringify({ session_id: 'fake', ...e })}\n`);
  event({ type: 'system', subtype: 'init', cwd, tools: ['Bash', 'Read', 'Edit', 'Write'] });
  for (const [i, command] of (step.commands ?? []).entries()) { // what the session runs; a delayMs below falls on the last one
    event({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: `t${i}`, name: 'Bash', input: { command } }] } });
    if (i < step.commands.length - 1) event({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `t${i}`, content: '' }] } });
  }

  // resetsIn: the reset in seconds after this call, so a slow start cannot put it in the past
  const { resetsIn, ...info } = step.rateLimit ?? {};
  if (step.rateLimit) event({ type: 'rate_limit_event', rate_limit_info: resetsIn ? { ...info, resetsAt: Math.ceil(at / 1000) + resetsIn } : info }); // the CLI's own line about the plan's usage limit
  if (step.testConcerns) step.output = { ...step.output, test_concerns: step.testConcerns }; // what a review found in the test changes
  if (step.testChanges) step.output = { ...step.output, test_changes: step.testChanges }; // existing tests a work session changed
  // what a session could do with committerDate: date its commits at will
  const gitEnv = step.committerDate ? { ...env, GIT_COMMITTER_DATE: step.committerDate } : env;
  // As execFileSync, but git's stderr goes to this call's stderr, not the process's.
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd, env: gitEnv, encoding: 'utf8' });
    if (r.stderr) stderr.write(r.stderr);
    if (r.error) throw r.error;
    if (r.status !== 0) throw Object.assign(new Error(`Command failed: git ${args.join(' ')}\n${r.stderr}`), r);
    return r.stdout.trim();
  };
  for (const [path, content] of Object.entries(step.write ?? {})) {
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), content);
  }
  for (const [path, base64] of Object.entries(step.writeBase64 ?? {})) { // a picture: the script is JSON, so its bytes come as base64
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), Buffer.from(base64, 'base64'));
  }
  for (const path of step.remove ?? []) rmSync(join(cwd, path), { force: true });
  if (step.commit) { git('add', '-A'); git('commit', '-q', '-m', step.commit); }
  if (step.replaceHead) { // what a hostile session could do: show a commit without the change in place of the head
    const fake = git('commit-tree', 'HEAD~1^{tree}', '-p', 'HEAD~1', '-m', step.commit ?? 'fake');
    git('replace', 'HEAD', fake);
  }
  for (const [key, value] of Object.entries(step.gitConfig ?? {})) git('config', key, value); // what a hostile session could do
  for (const args of step.git ?? []) git(...args); // likewise: any git command on the shared git data
  if (step.placeholders) { // what a killed sandbox leaves behind
    const gitDir = resolve(cwd, git('rev-parse', '--git-common-dir'));
    mkdirSync(join(cwd, '.claude'), { recursive: true });
    for (const f of [join(cwd, '.bashrc'), join(cwd, '.claude', 'settings.json'), join(gitDir, 'config.lock')]) { writeFileSync(f, ''); chmodSync(f, 0o444); }
  }
  if (step.delayMs) await wait(step.delayMs, undefined, { signal }); // a session that takes a while: time for a test to change GitHub meanwhile
  if (step.waitFor) { // a session at work until the test writes this file (an absolute path); bounded, as hang is
    const end = Date.now() + 120_000;
    while (!existsSync(step.waitFor)) {
      if (Date.now() > end) die(`${step.waitFor} never came`);
      await wait(20, undefined, { signal });
    }
  }
  if (step.hang) { await wait(60_000, undefined, { signal }); return 0; } // bounded, so a failed test cannot leak it forever
  stdout.write(JSON.stringify({ type: 'result', is_error: false, session_id: 'fake', structured_output: step.output, ...step.result })); // step.result: what the session used: num_turns, usage, …
  return 0;
});
