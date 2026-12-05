import * as say from './comments.mjs';
import { itemLabels } from './labels.mjs';
/** @import { Config } from './settings.mjs' */
/** @import { Gh } from './github.mjs' */

/**
 * One run on the board, from its start until it ends.
 * parked(): whether it is parked on GitHub (or being parked).
 * park(body): parks it on GitHub (itemLabels' park) once only; returns whether in-progress must stay.
 *   After the board halted, it posts nothing and returns the halt's answer.
 * end(): takes it off the board.
 * onStop(fn): while its session runs, fn stops it (board.stop, halt); returns a function that removes fn again.
 * @typedef {{ parked: () => boolean, park: (body: (label: string) => Promise<string>) => Promise<boolean>, end: () => void,
 *   onStop: (fn: (reason?: string) => void) => () => void }} RunHandle
 */

/**
 * The factory's running runs, and what happens to them after a fatal error.
 * start: puts a run on the board. halt(message): from then on halted() returns message; parks every run not yet parked
 * with a comment for a stop on the factory error, and only then calls every run's stopper with message. Never throws.
 * halted(): the fatal error's message, or null.
 * stop(issueNumber): stops that run's session with no reason (the footer's `k`); false when it has no session going.
 * @typedef {{ start: (issueNumber: number, run: { target: number, stage: string }) => RunHandle,
 *   halt: (message: string) => Promise<void>, halted: () => string | null, stop: (issueNumber: number) => boolean }} Board
 * @param {{ cfg: Config, gh: Pick<Gh, 'addLabel' | 'comment'>, log?: (msg: string) => void }} deps
 * @returns {Board}
 */
export function runBoard({ cfg, gh, log = () => {} }) {
  /** @type {Map<number, { issueNumber: number, target: number, stage: string, parking: Promise<boolean> | null, stopper: ((reason?: string) => void) | null }>} */
  const runs = new Map();
  /** @type {string | null} */
  let fatal = null;
  const labels = itemLabels({ cfg, gh, log });
  // Marked at once (parking is set before the first gh call), so the run's own stop or a second halt never parks it again.
  const parkOne = (entry, body) => (entry.parking ??= labels.park(entry.issueNumber, entry.target, body));
  return {
    start(issueNumber, { target, stage }) {
      const entry = { issueNumber, target, stage, parking: null, stopper: null };
      runs.set(issueNumber, entry);
      return {
        parked: () => entry.parking !== null,
        park: (body) => parkOne(entry, body),
        end: () => { if (runs.get(issueNumber) === entry) runs.delete(issueNumber); },
        onStop: (fn) => {
          entry.stopper = fn;
          return () => { if (entry.stopper === fn) entry.stopper = null; };
        },
      };
    },
    async halt(message) {
      fatal ??= message;
      const reason = say.reasons.factoryError(message);
      const todo = [...runs.values()].filter((e) => !e.parking);
      const parks = todo.map((e) => parkOne(e, async (label) => say.stopped(e.stage, reason, label, null, cfg.triggers.review, cfg.triggers.implement)));
      await Promise.all(parks);
      for (const e of runs.values()) e.stopper?.(message);
    },
    halted: () => fatal,
    stop(issueNumber) {
      const stopper = runs.get(issueNumber)?.stopper;
      if (!stopper) return false;
      stopper();
      return true;
    },
  };
}
