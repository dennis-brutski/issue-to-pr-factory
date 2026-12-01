// The lock the fake gh and claude take on their shared file. The file holds the holder's pid: a lock
// left by a killed fake (the factory's second Ctrl-C, a gh timeout) is cleared by world.start, before a
// factory runs, where nothing else can hold it. Here a call only ever waits for the lock.
import { openSync, writeSync, closeSync } from 'node:fs';

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Take the lock, waiting up to timeoutMs. Throws the last error when it cannot.
 * @param {string} lockFile
 * @param {number} [timeoutMs]
 */
export function acquireLock(lockFile, timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const fd = openSync(lockFile, 'wx');
      try { writeSync(fd, String(process.pid)); } finally { closeSync(fd); }
      return;
    } catch (e) {
      if (e.code !== 'EEXIST' || Date.now() > deadline) throw e;
      sleep(10);
    }
  }
}
