// The session log folder: runs/<target>/logs/issue-<n>/<ms>-<seq>-<session>.json, one file per agent session.
// The only place that names these files and reads them back; other files in the folder are not session logs.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { issueOfWorktree } from './names.mjs';
import { addUp, usageOf } from './usage.mjs';

const LOG = /^(\d+)-\d+-(.+)\.json$/;

/**
 * Where a new session's log goes.
 * @param {string} dir the issue's log folder
 * @param {number} seq the session's number within this run
 * @param {string} name the session, such as gate or implement
 * @param {number} [now] the time in ms
 * @returns {string}
 */
export const logPath = (dir, seq, name, now = Date.now()) => join(dir, `${now}-${seq}-${name}.json`);

/**
 * One log file's text.
 * @param {string} file
 * @returns {string | null} null when it cannot be read
 */
export const readLog = (file) => { try { return readFileSync(file, 'utf8'); } catch { return null; } };

// The session logs in one issue's folder with their text (null when unreadable), or null when there is no folder.
function logsIn(dir) {
  let files;
  try { files = readdirSync(dir); } catch { return null; }
  return files.flatMap((f) => {
    const m = LOG.exec(f);
    return m ? [{ stage: m[2], at: Number(m[1]), text: readLog(join(dir, f)) }] : [];
  });
}

/**
 * What every readable session of one issue used so far, over all runs.
 * @param {string} dir the issue's log folder
 * @returns {{ sessions: number, usage: ReturnType<typeof addUp> } | null} null when there is no readable session log
 */
export function issueTotals(dir) {
  const texts = (logsIn(dir) ?? []).map((l) => l.text).filter((t) => t !== null);
  if (!texts.length) return null;
  return { sessions: texts.length, usage: addUp(texts.map(usageOf)) };
}

/**
 * Every session log of a target, from the issue-<n> folders under its logs folder.
 * An unreadable log is a session with usage null.
 * @param {string} logs the target's logs folder
 * @returns {{ issue: number, stage: string, at: number, usage: ReturnType<typeof usageOf> }[] | null} null when there is no logs folder
 */
export function readSessions(logs) {
  let dirs;
  try { dirs = readdirSync(logs, { withFileTypes: true }); } catch { return null; }
  return dirs.flatMap((d) => {
    const issue = issueOfWorktree(d.name);
    if (!d.isDirectory() || issue === null) return [];
    return (logsIn(join(logs, d.name)) ?? []).map(({ stage, at, text }) => ({ issue, stage, at, usage: usageOf(text ?? '') }));
  });
}
