// The factory in a worker thread of the test, started by world.mjs for a world without real: true.
// It replaces spawn for this thread only: the fakes answer gh and claude right here, and bwrap is left out.
// Everything else, git too, stays a real process. factory.mjs itself runs unchanged.
import childProcess from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import { readdirSync, readFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { PassThrough } from 'node:stream';
import { text } from 'node:stream/consumers';
import { parentPort, workerData } from 'node:worker_threads';
import { gh } from './fakes/gh.mjs';
import { claude } from './fakes/claude.mjs';

const spawn = childProcess.spawn;
// The pid of each real process started here, which is also its process group (run in lib/exec.mjs starts it detached).
// It stays until the whole group is gone: what a process left in the background outlives it.
const live = new Set();

// Sends a signal to a group; 0 only looks. False when the group is gone.
const signalGroup = (pid, sig) => { try { return process.kill(-pid, sig); } catch { return false; } };

function spawnReal(cmd, args, opts) {
  const child = spawn(cmd, args, opts);
  if (child.pid === undefined) return child; // it could not start
  live.add(child.pid);
  child.once('exit', () => { if (!signalGroup(child.pid, 0)) live.delete(child.pid); });
  return child;
}

/**
 * A call answered in this thread, as a child process that run in lib/exec.mjs can use.
 * @param {(call: import('./fakes/lock.mjs').FakeCall) => Promise<number | null>} fake
 * @param {string[]} argv
 * @param {import('node:child_process').SpawnOptions} opts
 */
function answered(fake, argv, { cwd = process.cwd(), env = process.env, stdio }) {
  const stopped = new AbortController(), stdout = new PassThrough(), stderr = new PassThrough();
  const stdin = stdio?.[0] === 'pipe' ? new PassThrough() : null;
  const child = Object.assign(new EventEmitter(), {
    // Never a number: killGroup calls process.kill(-pid), and with 0 that would kill the test run's own process group.
    pid: undefined, stdin, stdout, stderr,
    kill() { stopped.abort(); return true; },
  });
  const answer = async () => {
    const read = Promise.all([once(stdout, 'end'), once(stderr, 'end')]);
    let code;
    try {
      const input = stdin ? await text(stdin) : '';
      code = await fake({ argv, env, cwd: String(cwd), stdin: input, stdout, stderr, signal: stopped.signal });
    } catch (e) { stderr.write(`${e.stack}\n`); code = 1; } // as a program that crashes
    stdout.end(); stderr.end();
    await read;
    child.emit('close', code);
  };
  setImmediate(answer); // the caller listens first
  return child;
}

// As the stand-in in fakes/bwrap-bin: the command after `--`, in --chdir, with only the --setenv variables.
function withoutBwrap(args, opts) {
  const env = {};
  let cwd = opts.cwd;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--setenv') { env[args[i + 1]] = args[i + 2]; i += 2; }
    else if (args[i] === '--chdir') cwd = args[++i];
    else if (args[i] === '--') return spawnReal(args[i + 1], args.slice(i + 2), { ...opts, cwd, env });
  }
  return answered(async () => 0, args, opts); // no `--`: the factory's sandbox probe
}

/** @type {any} */ (childProcess).spawn = (cmd, args, opts) => {
  if (cmd === 'gh') return answered(gh, args, opts);
  if (cmd === 'claude') return answered(claude, args, opts);
  return cmd === 'bwrap' ? withoutBwrap(args, opts) : spawnReal(cmd, args, opts);
};
syncBuiltinESMExports();

// The groups with a process that runs. A dead one that its parent has not noticed yet (a zombie) still answers
// a signal, maybe for ever, but does not count.
function runningGroups() {
  const groups = new Set();
  for (const pid of readdirSync('/proc').filter((name) => /^\d+$/.test(name))) {
    let stat;
    try { stat = readFileSync(`/proc/${pid}/stat`, 'utf8'); } catch { continue; } // gone meanwhile
    const [state, , group] = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    if (state !== 'Z' && state !== 'X') groups.add(Number(group));
  }
  return groups;
}

// Kills each group, as killGroup in lib/exec.mjs does, and forgets those that are gone.
function killAll() {
  for (const pid of live) if (!signalGroup(pid, 'SIGKILL')) live.delete(pid);
  if (!live.size) return;
  const groups = runningGroups();
  for (const pid of live) if (!groups.has(pid)) live.delete(pid);
}

// Kills what runs and ends the thread once all of it is gone. The factory may start more meanwhile, so it looks again.
async function end() {
  for (killAll(); live.size; killAll()) await new Promise((resolve) => setTimeout(resolve, 5));
  process.exit();
}

// world.mjs waits for this, blocked, before it deletes the world's folder. Nothing of the factory runs after it.
process.on('exit', () => {
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (killAll(); live.size; killAll()) Atomics.wait(pause, 0, 0, 5); // when the factory ended by itself
  Atomics.store(workerData.ended, 0, 1);
  Atomics.notify(workerData.ended, 0);
});

// A signal from the test. A thread gets no real ones, so the factory's own listeners are called.
parentPort.on('message', (sig) => {
  if (sig !== 'SIGKILL' && process.emit(sig)) return;
  parentPort.postMessage(sig); // nobody listens yet: it ends the factory, as it ends a process
  end();
});
parentPort.unref(); // the factory decides when the thread is done

await import('../../factory.mjs');
