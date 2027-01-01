// The lock the fake gh and claude take on their shared file. The file holds the holder's pid: a lock
// left by a killed fake (the factory's second Ctrl-C, a gh timeout) is cleared by world.start, before a
// factory runs, where nothing else can hold it. Here a call only ever waits for the lock.
import { openSync, writeSync, closeSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// One try: true when the lock is now ours, false when another holds it. Throws that error once the deadline is past.
function tryLock(lockFile, deadline) {
  try {
    const fd = openSync(lockFile, 'wx');
    try { writeSync(fd, String(process.pid)); } finally { closeSync(fd); }
    return true;
  } catch (e) {
    if (e.code !== 'EEXIST' || Date.now() > deadline) throw e;
    return false;
  }
}

/**
 * Take the lock, waiting up to timeoutMs. Blocks the process meanwhile. Throws the last error when it cannot.
 * @param {string} lockFile
 * @param {number} [timeoutMs]
 */
export function acquireLock(lockFile, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  while (!tryLock(lockFile, deadline)) sleep(10);
}

/**
 * Take the lock as acquireLock does, but wait with a timer, so the process goes on. Rejects with the last error
 * when it cannot, or when the signal stops the wait; the lock is then not taken.
 * Give the lock back before any await: acquireLock in the same process would wait for it forever.
 * @param {string} lockFile
 * @param {number} timeoutMs
 * @param {AbortSignal} [signal]
 */
export async function waitForLock(lockFile, timeoutMs, signal) {
  const deadline = Date.now() + timeoutMs;
  while (!tryLock(lockFile, deadline)) await wait(10, undefined, { signal });
}

/** Thrown to end a fake's call early, in place of process.exit; its message is already written. */
export class Exit extends Error {
  /** @param {number} code */
  constructor(code) { super(`exit ${code}`); this.code = code; }
}

/**
 * One call of a fake program, with what a process would have of its own.
 * @typedef {object} FakeCall
 * @property {string[]} argv the arguments, without node and the script
 * @property {Record<string, string | undefined>} env never changed
 * @property {string} cwd
 * @property {string | (() => string)} [stdin] the text, or a function that reads it, called only when the command wants it
 * @property {{ write: (text: string) => unknown }} stdout
 * @property {{ write: (text: string) => unknown }} stderr
 * @property {AbortSignal} [signal] stops the call: it writes nothing more and gives null
 */

/**
 * Run a fake's body and give its exit code: null for a stopped call, as for a killed process.
 * Rejects with what else the body throws; as a program that is a crash with exit code 1.
 * @param {FakeCall} call
 * @param {(call: FakeCall & { stdin: () => string }) => Promise<number>} body
 * @returns {Promise<number | null>}
 */
export async function answer(call, body) {
  const { stdin = '', signal } = call;
  const guarded = (to) => ({ write: (text) => { signal?.throwIfAborted(); return to.write(text); } });
  try {
    signal?.throwIfAborted();
    const code = await body({ ...call, stdin: typeof stdin === 'function' ? stdin : () => stdin, stdout: guarded(call.stdout), stderr: guarded(call.stderr) });
    return signal?.aborted ? null : code;
  } catch (e) {
    if (signal?.aborted) return null;
    if (e instanceof Exit) return e.code;
    throw e;
  }
}
