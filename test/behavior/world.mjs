// A throwaway world for running the real factory: a local bare repo as origin,
// a fake GitHub (fakes/gh.mjs) and a fake Claude (fakes/claude.mjs).
//
// The factory runs in a thread of the test (factory-thread.mjs), which is much faster than a process: the fakes
// answer gh and claude in that thread, and bwrap is left out. Git, setup and checks stay real processes.
// A test needs world({ real: true }), which starts the factory as a process with the fakes first on PATH, when it:
// - sets home: in a thread os.homedir() is the real home folder;
// - sends the factory SIGKILL, checks that an agent's own process dies, or is about the factory's lock;
// - is about what the sandbox, the environment or git's data may do, or tests the whole path with real processes.
// A test that needs it for another reason says why in a comment.
import { mkdirSync, writeFileSync, readFileSync, rmSync, renameSync, cpSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { Worker } from 'node:worker_threads';
import { tempDir } from '../fakes/tmp.mjs';
import { acquireLock } from './fakes/lock.mjs';
import { config } from '../../config.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const FAKES_BIN = join(HERE, 'fakes', 'bin');
export const FAKE_BWRAP_BIN = join(HERE, 'fakes', 'bwrap-bin');
// Inside an agent's own sandbox bwrap cannot start; the factory's check run, where it can, still uses the real one.
const bwrapWorks = (() => { try { execFileSync('bwrap', ['--ro-bind', '/', '/', '--dev', '/dev', '--unshare-net', 'true'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const BINS = bwrapWorks ? FAKES_BIN : `${FAKES_BIN}:${FAKE_BWRAP_BIN}`;
const FACTORY = join(HERE, '..', '..', 'factory.mjs');
const OWNER = 'dennis-brutski';
const ID = ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid'];
// On a busy machine (several npm test runs at once) a test that takes 6s alone can take well over 20s.
// So every wait holds for at least this long; a per-call wait only matters when it is longer.
// A passing test is just as fast: until returns as soon as its condition holds.
export const UNTIL_FLOOR_MS = 120_000;
export const EXIT_SETTLE_MS = 1000; // until fails this long after the last factory exited, or after a run parked, not at once
// A run's park line in the factory output ("05:34:33  demo #1  │ ⏸ implement parked: …"), anchored at its start as in
// lib/look.mjs: not a detail line under another outcome that quotes the agent, nor "could not be parked: …".
const PARK_LINE = /^(?:\d\d:\d\d:\d\d +)?(?:[^\s:]+ )?#\d+ +(?:│ \S+ )?(?:\S+ )?parked: /;
const ANSI = /\x1b\[[0-9;]*m/g;
// How long a write waits for the fake GitHub state's or the script's lock, here and in the fakes.
export const LOCK_WAIT_MS = 120_000;

// A fake that is killed (the factory's second Ctrl-C, a gh timeout) leaves its lock behind; fakes/lock.mjs
// writes the holder's pid into it. Such a lock is cleared only by start, when no factory of the world runs
// and so nothing else can hold it. An empty lock is a holder killed before it wrote its pid, or one being made.
const EMPTY_STALE_MS = 2000;
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; } };
function clearStaleLock(lock) {
  let text;
  try { text = readFileSync(lock, 'utf8'); } catch { return; }
  const pid = Number(text);
  const stale = text === '' ? Date.now() - statSync(lock).mtimeMs > EMPTY_STALE_MS : Number.isInteger(pid) && pid > 0 && !alive(pid);
  if (stale) rmSync(lock, { force: true });
}

const SEED = {
  'package.json': JSON.stringify({ name: 'demo', version: '1.0.0', private: true, type: 'module', scripts: {
    test: 'node --test', e2e: 'node -e ""',
  } }, null, 2) + '\n',
  'package-lock.json': JSON.stringify({ name: 'demo', version: '1.0.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'demo', version: '1.0.0' } } }, null, 2) + '\n',
  '.gitignore': 'node_modules/\n',
  'src/a.js': 'export const a = 1;\n',
  'test/a.test.js': "import { test } from 'node:test';\ntest('a', () => {});\n",
};

// Each seed's origin is built once per test file; every world gets its own copy of it.
const origins = new Map();
let originsDir = null;
/** @returns {number} how many origin repos this test file has built */
export const originsBuilt = () => origins.size;

function builtOrigin(seed) {
  const key = JSON.stringify(seed);
  if (origins.has(key)) return origins.get(key);
  originsDir ??= tempDir('factory-origins-');
  const dir = join(originsDir, String(origins.size)), origin = join(dir, 'origin.git'), work = join(dir, 'seed');
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...ID, ...args], { encoding: 'utf8' }).trim();
  execFileSync('git', ['init', '-q', '--bare', '-b', 'master', origin]);
  execFileSync('git', ['init', '-q', '-b', 'master', work]);
  for (const [path, content] of Object.entries(seed)) { mkdirSync(dirname(join(work, path)), { recursive: true }); writeFileSync(join(work, path), content); }
  git(work, 'add', '-A'); git(work, 'commit', '-q', '-m', 'init');
  // Relative, so it points at each copy's own origin (git -C seed resolves it from the seed folder).
  git(work, 'remote', 'add', 'origin', '../origin.git'); git(work, 'push', '-q', 'origin', 'master');
  origins.set(key, dir);
  return dir;
}

// The fake project sets up and checks with node itself: npm would only add its own node processes.
// Setup makes node_modules, so a test can see whether setup ran.
const SETUP = [['node', ['-e', "require('fs').mkdirSync('node_modules', { recursive: true })"]]];

// A home folder of its own hides ~/.gitconfig, so the git identity is passed on, the real one where there is one.
const homeEnv = (home, env) => {
  const get = (k) => { try { return execFileSync('git', ['config', '--global', k], { encoding: 'utf8' }).trim(); } catch { return ''; } };
  return { HOME: home, GIT_AUTHOR_NAME: env.GIT_AUTHOR_NAME || get('user.name') || 'Factory Test', GIT_AUTHOR_EMAIL: env.GIT_AUTHOR_EMAIL || get('user.email') || 'test@example.invalid' };
};

// The factory in a thread of this process (factory-thread.mjs), with what world uses of a child process.
// exit comes once all output is in; its signal is the one that ended the thread, as for a process.
/** @param {string[]} args @param {Record<string, string | undefined>} env */
function spawnThread(args, env) {
  const ended = new Int32Array(new SharedArrayBuffer(4));
  const worker = new Worker(new URL('./factory-thread.mjs', import.meta.url), { argv: args, env, stdout: true, stderr: true, workerData: { ended } });
  const proc = Object.assign(new EventEmitter(), {
    pid: undefined, stdout: worker.stdout, stderr: worker.stderr,
    exitCode: /** @type {number | null} */ (null), signalCode: /** @type {string | null} */ (null),
    kill(/** @type {string} */ sig) {
      if (sig === 'SIGKILL') throw new Error('SIGKILL needs a real process: a factory in a thread has none: add real: true to world()');
      worker.postMessage(sig);
      return true;
    },
    // Ends the thread and every process it started. Blocks until they are gone, so the world's folder can be deleted after it.
    end() {
      endedBy = 'SIGKILL';
      worker.postMessage(endedBy);
      if (Atomics.wait(ended, 0, 0, UNTIL_FLOOR_MS) !== 'timed-out') return;
      worker.terminate();
      throw new Error('the factory thread did not end, and may have left processes behind');
    },
  });
  /** @type {string | null} */
  let endedBy = null;
  let crash = '';
  worker.on('message', (sig) => { endedBy = sig; }); // a signal the factory did not listen for yet
  worker.on('error', (/** @type {any} */ e) => { crash = `${e?.stack ?? e}\n`; }); // what a process would print on stderr
  const closed = [once(worker.stdout, 'end'), once(worker.stderr, 'end')];
  worker.on('exit', async (code) => {
    await Promise.all(closed);
    if (crash) proc.stderr.emit('data', crash);
    if (endedBy) proc.signalCode = endedBy; else proc.exitCode = code;
    proc.emit('exit', proc.exitCode, proc.signalCode);
  });
  return proc;
}

// The factory makes its labels on GitHub at every start when they are missing; a world has them
// already, so a start does not run one fake gh per label. labels: false starts without them.
const LABELS = [...Object.values(config.triggers), ...Object.values(config.states), 'backlog'];

// home: the factory's home folder (HOME), for held-out tests, which must lie in it; the git identity then comes from the environment.
// exitLimitMs: how long awaiting a factory's exited waits before it stops the factory and fails (world.test.mjs shortens it).
// real: start runs the factory as a process, not in a thread of this one; the top of this file says when a test needs it.
/** @param {{ seed?: Record<string, string>, settings?: Record<string, unknown>, name?: string, labels?: boolean, home?: string, exitLimitMs?: number, real?: boolean }} [opts] */
export async function world({ seed = SEED, settings = {}, name = 'demo', labels = true, home, exitLimitMs = UNTIL_FLOOR_MS, real = false } = {}) {
  if (home && !real) throw new Error('home needs a real process, so add real: true: os.homedir() in a thread is the real home folder, whatever HOME says');
  const dir = tempDir('factory-world-');
  const origin = join(dir, 'origin.git');
  const ghState = join(dir, 'gh.json'), script = join(dir, 'claude-script.json'), log = join(dir, 'claude-log.jsonl');
  // origin.git, and seed: a clone of it that tests commit in to land work on master.
  cpSync(builtOrigin(seed), dir, { recursive: true });

  writeFileSync(ghState, JSON.stringify({ login: OWNER, nextNumber: 1, items: [], calls: [], ...(labels && { repoLabels: LABELS }) }));
  writeFileSync(script, '{}'); writeFileSync(log, '');
  const settingsFile = join(dir, `${name}.mjs`);
  const runDir = join(dir, 'run');
  // The factory's Claude login folder: empty, so behaviour tests never use the real login or reach the network.
  const claudeConfig = join(dir, 'claude-config'); mkdirSync(claudeConfig);
  // The folder of the cockpit page's local.web.json: empty, so the developer's own page settings never go over the target.
  const pageDir = join(dir, 'page'); mkdirSync(pageDir);
  // The folder of local.mjs: empty too, so the developer's own settings never reach a test. A test may put a local.mjs in it.
  const settingsDir = join(dir, 'settings'); mkdirSync(settingsDir);
  writeFileSync(settingsFile, `export default ${JSON.stringify({ repo: `${OWNER}/${name}`, owner: OWNER, ownerName: 'Dennis', baseBranch: 'master', protectedFiles: ['package.json', 'package-lock.json'], testDirs: ['test/'], setup: SETUP, checks: [['node', ['--test']]], env: { FAKE_CLAUDE_SCRIPT: script, FAKE_CLAUDE_LOG: log }, remoteUrl: origin, runDir, pollSec: 1, webPort: null, ...settings })};\n`);

  const readGh = () => JSON.parse(readFileSync(ghState, 'utf8'));
  // Same lock and atomic write as the fake gh, which may be writing at the same moment.
  const change = (fn) => {
    const lock = `${ghState}.lock`;
    acquireLock(lock, LOCK_WAIT_MS);
    try {
      const s = readGh(); fn(s);
      writeFileSync(`${ghState}.tmp`, JSON.stringify(s, null, 1)); renameSync(`${ghState}.tmp`, ghState);
    } finally { rmSync(lock, { force: true }); }
  };
  const now = () => new Date().toISOString();
  const running = new Set(), outputs = [];
  let started = false, lastExit, lastExitAt = 0; // lastExit: the last factory's exit code, or its signal; lastExitAt: when
  const kill = (p) => { if (!real) p.end(); else try { process.kill(-p.pid, 'SIGKILL'); } catch {} };
  const tailOf = (text) => `\n--- factory output ---\n${text.slice(-3000)}`;

  const w = {
    dir, origin, runDir, settingsFile,
    claudeConfig, pageDir, settingsDir,
    // assignees: who the issue is assigned to; the factory's bot (the owner, without one) unless a test says otherwise.
    issue({ title = 'Change a', body = 'Do it.', labels = [], by = OWNER, author = OWNER, assignees = [/** @type {string} */ (settings.bot ?? OWNER)] } = {}) {
      let n;
      change((s) => {
        n = s.nextNumber++;
        s.items.push({ number: n, kind: 'issue', title, body, author, state: 'OPEN', labels: [...labels],
          labelEvents: labels.map((label) => ({ label, actor: by, at: now() })), comments: [], assignees: [...assignees] });
      });
      return n;
    },
    label(n, label, by = OWNER) { change((s) => { const i = s.items.find((x) => x.number === n); i.labels.push(label); i.labelEvents.push({ label, actor: by, at: now() }); }); },
    rename(n, title, by = OWNER) { change((s) => { const i = s.items.find((x) => x.number === n); i.title = title; i.renames ??= []; i.renames.push({ actor: by, at: now() }); }); },
    edit(n, body) { change((s) => { const i = s.items.find((x) => x.number === n); i.body = body; i.lastEditedAt = now(); }); },
    unlabel(n, label) { change((s) => { const i = s.items.find((x) => x.number === n); i.labels = i.labels.filter((l) => l !== label); }); },
    /** @param {number} n @param {string} body @param {{ by?: string, path?: string }} [opts] */
    comment(n, body, { by = OWNER, path } = {}) { change((s) => { s.items.find((x) => x.number === n).comments.push({ author: by, body, at: now(), ...(path ? { path } : {}) }); }); },
    slowLists(ms) { change((s) => { s.listDelayMs = ms; }); }, // the fake gh waits this long after each list call
    block(n, by) { change((s) => { const i = s.items.find((x) => x.number === n); i.blockedBy = [...(i.blockedBy ?? []), by]; }); }, // a blocked-by link
    closeIssue(n) { change((s) => { s.items.find((x) => x.number === n).state = 'CLOSED'; }); },
    merge(n) { change((s) => { s.items.find((x) => x.number === n).state = 'MERGED'; }); },
    ci(n, state, failedUrl = null) { change((s) => { s.items.find((x) => x.number === n).ci = { state, failedUrl }; }); }, // the head commit's checks
    state: readGh,
    item: (n) => readGh().items.find((x) => x.number === n),
    pr: () => readGh().items.find((x) => x.kind === 'pr'),
    // A change to the fake GitHub's state, under its lock: fn gets the state and changes it in place.
    change,
    // Under the script's lock, as the fake claude reads and rewrites it (fakes/claude.mjs).
    script(n, steps) {
      const lock = `${script}.lock`;
      acquireLock(lock, LOCK_WAIT_MS);
      try {
        const s = JSON.parse(readFileSync(script, 'utf8'));
        s[n] = [...(s[n] ?? []), ...steps];
        writeFileSync(script, JSON.stringify(s));
      } finally { rmSync(lock, { force: true }); }
    },
    claudeCalls: () => readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)),
    branch(name) {
      try { execFileSync('git', ['--git-dir', origin, 'rev-parse', '--verify', '-q', name], { stdio: 'ignore' }); } catch { return null; }
      const lines = (args) => execFileSync('git', ['--git-dir', origin, ...args], { encoding: 'utf8' }).split('\n').filter(Boolean);
      return { subjects: lines(['log', '--format=%s', `master..${name}`]).reverse(), files: lines(['diff', '--name-only', `master...${name}`]) };
    },
    // args: the factory's whole command line, when it is not this world's one target; more: variables to add to its environment.
    start(extraArgs = [], { args = [settingsFile, ...extraArgs], env: more = {} } = {}) {
      // node --test marks its children with NODE_TEST_CONTEXT; a project's own `node --test`
      // inheriting it reports to us instead and exits 0 even when its tests fail.
      // node --test in a terminal sets FORCE_COLOR; the factory would then colour its piped
      // output and the tests, which match plain text, would fail.
      const { NODE_TEST_CONTEXT, FORCE_COLOR, ...env } = process.env;
      if (running.size === 0) for (const lock of [`${ghState}.lock`, `${script}.lock`]) clearStaleLock(lock);
      const factoryEnv = { ...env, PATH: `${BINS}:${env.PATH}`, FAKE_GH_STATE: ghState, FAKE_CLAUDE_SCRIPT: script, FAKE_CLAUDE_LOG: log,
        CLAUDE_CONFIG_DIR: claudeConfig, FACTORY_PAGE_DIR: pageDir, FACTORY_SETTINGS_DIR: settingsDir, ...(home && homeEnv(home, env)), ...more };
      /** @type {any} */
      const proc = real ? spawn(process.execPath, [FACTORY, ...args], { env: factoryEnv, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
        : spawnThread(args, factoryEnv);
      let out = '';
      proc.stdout.on('data', (d) => { out += d; });
      proc.stderr.on('data', (d) => { out += d; });
      running.add(proc); started = true;
      outputs.push(() => out);
      const exit = new Promise((resolve) => proc.on('exit', (code, sig) => { running.delete(proc); lastExit = code ?? sig; lastExitAt = Date.now(); resolve(code ?? sig); }));
      // A factory that never exits (a test run on the base, where the behaviour it expects is missing) would
      // keep its awaiter waiting forever. The limit starts when a test first reads exited, so a factory nobody
      // awaits, or one a test lets run for long before it stops it, is not affected; and nothing rejects unless awaited.
      /** @type {Promise<number | string> | undefined} */
      let limited;
      const awaited = () => limited ??= new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          kill(proc);
          reject(new Error(`the factory did not exit within ${exitLimitMs / 1000} s${tailOf(out)}`));
        }, exitLimitMs);
        exit.then((v) => { clearTimeout(timer); resolve(v); });
      });
      return { proc, output: () => out, signal: (sig) => proc.kill(sig), get exited() { return awaited(); } };
    },
    async until(fn, ms = UNTIL_FLOOR_MS, what = 'condition') {
      const end = Date.now() + Math.max(ms, UNTIL_FLOOR_MS);
      const tail = () => tailOf(outputs.map((o) => o()).join('\n---\n'));
      // Output that was there before this call does not count: a test may wait for something after a park.
      // A factory started during the call counts from its first line.
      const seen = outputs.map((o) => o().length);
      // The factory labels before it prints the park line, so a test that waited for the label can call
      // until before that line lands. A park line counts only once a park label was added during this call.
      const parkLabels = () => readGh().items.reduce((k, i) => k + i.labelEvents.filter((e) => e.label === config.states.needsHuman).length, 0);
      const labelsBefore = parkLabels();
      let park = null, parkAt = 0;
      const findPark = () => {
        if (park) return;
        // Read before the output: lines already there when no new label was seen are not this call's park.
        const labelled = parkLabels() !== labelsBefore;
        outputs.forEach((o, i) => {
          const out = o(), end = out.lastIndexOf('\n') + 1, from = seen[i] ?? 0;
          if (park || end <= from) return;
          if (labelled) park = out.slice(from, end).split('\n').map((l) => l.replace(ANSI, '')).find((l) => PARK_LINE.test(l))?.trim() ?? null;
          seen[i] = end;
          if (park) parkAt = Date.now();
        });
      };
      for (;;) {
        // Once every factory started here has exited and settled, nothing changes any more: check once
        // more, then fail. The settle time lets what the factory leaves behind (an agent it just killed,
        // reparented and not yet reaped) catch up.
        const gone = started && running.size === 0 && Date.now() - lastExitAt > EXIT_SETTLE_MS;
        // A parked run does not exit: the factory keeps polling. The settle time lets the label and
        // comment that follow the park line land, for a test that waits for the park itself.
        findPark();
        const stuck = park !== null && Date.now() - parkAt > EXIT_SETTLE_MS;
        if (await fn()) return;
        if (stuck) throw new Error(`${what}: the run parked: ${park}${tail()}`);
        if (gone) throw new Error(`${what}: no factory is running (it exited with ${lastExit})${tail()}`);
        if (Date.now() > end) throw new Error(`timed out waiting for ${what}${tail()}`);
        await new Promise((r) => setTimeout(r, 100));
      }
    },
    close() {
      for (const p of running) kill(p);
      rmSync(dir, { recursive: true, force: true });
    },
  };
  return w;
}
