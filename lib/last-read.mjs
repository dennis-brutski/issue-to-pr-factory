// Whether the last read of GitHub can still be trusted: each target's last read, when something may have changed what it
// shows, and the outage with its growing wait. The poll loop (lib/loop.mjs) and the cockpit's inbox both ask here.
import { unavailable } from './github.mjs';
import { githubBack, githubDown } from './log-lines.mjs';
import { pollText } from './startup.mjs';
/** @import { Config } from './settings.mjs' */
/** @import { Gh, Snapshot } from './github.mjs' */

/** @typedef {{ at: number, snapshot: Snapshot }} LastRead a poll's read of one target (gh.readRepo), and when it was asked for */
/** @typedef {ReturnType<typeof lastReads>} LastReads */

// After this many failed tries in a row, the wait between tries grows no more: 1, 2, 4, 8, then 16 polls.
const OUTAGE_MAX_TRIES = 5;

/**
 * The last read of every target, by target name, and the outage they share. Held in memory only.
 * @param {{ now?: () => number }} [opts]
 */
export function lastReads({ now: clock = Date.now } = {}) {
  /** @type {Map<string | undefined, LastRead>} */
  const reads = new Map();
  // When something last may have changed what a read of the target shows.
  /** @type {Map<string, number>} */
  const changes = new Map();
  // While GitHub is unavailable: how many tries failed in a row, and how many polls to skip before the next. answered: the
  // next try's read worked, and no later call of that poll failed so far.
  /** @type {{ tries: number, skip: number, answered: boolean } | null} */
  let outage = null;

  const isDown = () => !!outage && !outage.answered;
  /** @param {string} target */
  const changed = (target) => { changes.set(target, clock()); };
  /** @param {unknown} error @param {{ pollSec: number, factoryLog: (msg: string) => void }} opts */
  const failed = (error, { pollSec, factoryLog }) => {
    if (!unavailable(error)) return false;
    if (isDown()) return true;
    const tries = Math.min((outage?.tries ?? 0) + 1, OUTAGE_MAX_TRIES);
    outage = { tries, skip: 2 ** (tries - 1) - 1, answered: false };
    factoryLog(githubDown(pollText((outage.skip + 1) * pollSec), /** @type {any} */ (error)?.message ?? String(error)));
    return true;
  };

  return {
    /**
     * Reads every target's repo at the same time (gh.readRepo), once, and keeps each read. During an outage it reads
     * nothing until the wait is over. One read that finds GitHub unavailable stops the poll for every target (see failed).
     * A read that works does not end the outage yet: the poll's other calls may still fail (see pollWorked).
     * Another failure is the target's own line, and only that target sits the poll out.
     * @template {{ cfg: Config, gh: Partial<Gh>, log?: (msg: string) => void }} B
     * @param {B[]} bundles the targets to read, at least one
     * @param {{ factoryLog?: (msg: string) => void, now?: () => number }} [opts] now: the poll's clock, this module's when left out
     * @returns {Promise<{ b: B, snapshot: Snapshot }[] | null>} the reads that worked; null when the poll is skipped
     */
    async poll(bundles, { factoryLog = () => {}, now = clock } = {}) {
      if (outage?.skip) { outage.skip--; return null; }
      if (outage) outage.answered = true; // until a call of this poll fails
      const at = now();
      const answers = await Promise.all(bundles.map(async (b) => {
        try { return { b, snapshot: await /** @type {Gh} */ (b.gh).readRepo(b.cfg) }; } catch (error) { return { b, error }; }
      }));
      const down = answers.find((r) => r.error && unavailable(r.error));
      if (down) {
        failed(down.error, { pollSec: bundles[0].cfg.pollSec, factoryLog });
        return null;
      }
      const ok = [];
      for (const { b, snapshot, error } of answers) {
        if (error) { b.log?.(`could not list issues: ${error.message}`); continue; }
        reads.set(b.cfg.target, { at, snapshot: /** @type {Snapshot} */ (snapshot) });
        ok.push({ b, snapshot: /** @type {Snapshot} */ (snapshot) });
      }
      return ok;
    },
    /**
     * The poll's last read of a target, however old and whatever happened since.
     * @param {string | undefined} target
     * @returns {LastRead | null} null before the first read
     */
    last: (target) => reads.get(target) ?? null,
    /**
     * The poll's last read of a target, while nothing may have changed what it shows since it was asked for.
     * @param {string} target
     * @param {{ halted?: boolean, pollSec?: number }} [opts] halted: no poll reads this target again;
     *   pollSec: the time between polls, no age limit when left out
     * @returns {LastRead | null} null before the first read, or once it may be out of date: also when the target halted,
     *   during an outage, and when the read is older than one and a half polls
     */
    fresh(target, { halted = false, pollSec = Infinity } = {}) {
      const read = reads.get(target);
      if (!read || halted || outage || clock() - read.at > pollSec * 1500) return null;
      return (changes.get(target) ?? -Infinity) < read.at ? read : null;
    },
    /**
     * Notes that something may have changed on GitHub for this target just now: a read asked for up to now is no longer
     * fresh. The cockpit says so when a write starts and again when it ended, worked or not.
     */
    changed,
    /**
     * gh with each call but the poll's read noted as a change of its target (the cfg it gets first) when the call ended,
     * worked or not. A call without a target notes nothing.
     * @template {Record<string, any>} G
     * @param {G} gh
     * @returns {G}
     */
    noteCalls(gh) {
      const wrap = (fn) => (...args) => {
        const target = args[0]?.target;
        const note = () => { if (typeof target === 'string') changed(target); };
        let r;
        try { r = fn(...args); } catch (e) { note(); throw e; }
        if (r instanceof Promise) return r.finally(note);
        note();
        return r;
      };
      return /** @type {G} */ (Object.fromEntries(Object.entries(gh).map(([name, v]) => [name, typeof v === 'function' && name !== 'readRepo' ? wrap(v) : v])));
    },
    /** Whether GitHub is unavailable as far as this poll knows: its read or a later call failed, or the poll is skipped. */
    isDown,
    /**
     * Takes what a gh call of the poll threw. When it means GitHub is unavailable (a 5xx or a rate limit), the outage
     * starts, or its wait grows, with one factory line; a second such failure in the same poll changes nothing.
     * @returns {boolean} false when it is another failure, which is then the caller's to handle
     */
    failed,
    /**
     * After a poll's housekeeping: ends the outage, with one factory line, when the poll's read and every call since
     * worked. GitHub may answer the read and still refuse the rest, and the waits must then keep growing.
     * @param {(msg: string) => void} factoryLog
     */
    pollWorked(factoryLog) {
      if (!outage || isDown()) return;
      outage = null;
      factoryLog(githubBack());
    },
  };
}
