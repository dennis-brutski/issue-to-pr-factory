// The lock the fake gh and claude take on their shared file. The factory kills its children with
// SIGKILL on a second Ctrl-C, which skips any clean-up, so a lock can outlive its holder: the file
// holds the holder's pid, and a lock whose holder is gone is taken over.
import { openSync, writeSync, closeSync, readFileSync, statSync, renameSync, linkSync, rmSync } from 'node:fs';

const EMPTY_STALE_MS = 2000; // a holder killed between creating the file and writing its pid
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const alive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code !== 'ESRCH'; }
};

/** The lock file's content if its holder is gone, else null (held, or gone already). */
function staleContent(lockFile) {
  try {
    const text = readFileSync(lockFile, 'utf8');
    if (text === '') return Date.now() - statSync(lockFile).mtimeMs > EMPTY_STALE_MS ? text : null;
    const pid = Number(text);
    return Number.isInteger(pid) && pid > 0 && !alive(pid) ? text : null;
  } catch { return null; }
}

/** Move a stale lock aside; put it back if a new holder took it in between. */
function takeOver(lockFile, stale) {
  const aside = `${lockFile}.${process.pid}.stale`;
  try { renameSync(lockFile, aside); } catch { return; }
  try {
    if (readFileSync(aside, 'utf8') !== stale) linkSync(aside, lockFile);
  } catch { /* a third process holds it now; it keeps it */ }
  rmSync(aside, { force: true });
}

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
      const stale = staleContent(lockFile);
      if (stale !== null) takeOver(lockFile, stale);
      else sleep(10);
    }
  }
}
