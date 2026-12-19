import { spawn } from 'node:child_process';

// Live child processes, so the stop button can kill them.
export const children = new Set();

export function killGroup(child, signal = 'SIGKILL') {
  try { process.kill(-child.pid, signal); } catch { try { child.kill(signal); } catch { /* already gone */ } }
}

// Runs a program. Never throws and never rejects: a non-zero exit, a missing
// program, a timeout and going idle are all reported in the result.
// inheritEnv: false gives the program exactly `env`, nothing of the factory's own environment.
/**
 * @param {string} cmd
 * @param {string[]} args
 * @param {{ cwd?: string, env?: Record<string, string>, timeoutMs?: number, input?: string, inheritEnv?: boolean,
 *   onLine?: (line: string) => void, signal?: AbortSignal, idleMs?: number, raw?: boolean }} [opts]
 *   onLine: gets each stdout line as it arrives, without its line break; stdout is still collected whole.
 *   signal: aborting it kills the program's process group, as a timeout does; the result then says stopped.
 *   idleMs: no new stdout line for this long kills the process group, as a timeout does; the result then says idle
 *   (idle is in the result only with idleMs).
 *   raw: stdout comes as undecoded `bytes` and the text `stdout` stays empty; not for use with onLine or idleMs.
 * @returns {Promise<{ code: number | null, stdout: string, stderr: string, timedOut: boolean, stopped?: boolean, idle?: boolean, bytes?: Buffer }>}
 */
export function run(cmd, args, { cwd, env, timeoutMs, input, inheritEnv = true, onLine, signal, idleMs, raw = false } = {}) {
  return new Promise((resolve) => {
    let stdout = '', stderr = '', timedOut = false, stopped = false, idle = false, timer, idleTimer, settled = false, partial = '';
    const chunks = [];
    const stop = () => { stopped = true; killGroup(child); };
    const awake = () => {
      if (!idleMs || settled) return;
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => { idle = true; killGroup(child); }, idleMs);
    };
    const done = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(idleTimer);
      signal?.removeEventListener('abort', stop);
      children.delete(child);
      if (onLine && partial) onLine(partial);
      resolve({ code, stdout, stderr, timedOut, stopped, ...(idleMs ? { idle } : {}), ...(raw ? { bytes: Buffer.concat(chunks) } : {}) });
    };
    // detached: own process group, so a kill reaches grandchildren (npm → node → chromium).
    const child = spawn(cmd, args, {
      cwd, env: env ? (inheritEnv ? { ...process.env, ...env } : env) : process.env, detached: true,
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    });
    children.add(child);
    // As UTF-8 streams: a character split across two chunks is held back until it is whole.
    if (!raw) child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      if (raw) { chunks.push(d); return; }
      stdout += d;
      if (!onLine && !idleMs) return;
      const lines = (partial + d).split('\n');
      partial = lines.pop();
      if (lines.length) awake();
      for (const line of lines) onLine?.(line);
    });
    child.stderr.on('data', (d) => { stderr += d; });
    child.on('error', (e) => { stderr += String(e.message); done(127); });
    child.on('close', (code) => done(code));
    if (input !== undefined) { child.stdin.on('error', () => {}); child.stdin.end(input); }
    if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop);
    awake();
    if (timeoutMs) timer = setTimeout(() => { timedOut = true; killGroup(child); }, timeoutMs);
  });
}
