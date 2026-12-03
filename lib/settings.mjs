import { existsSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { config } from '../config.mjs';
import { same } from './text.mjs';
import { isPrivateAddress } from './web-auth.mjs';

const NAME = /^[a-z0-9][a-z0-9-]*$/;

// Defaults kept here rather than in config.mjs; config.mjs, local.mjs and the target go over them.
// maxParallelChecks: how many check runs (checks, held-out checks, test files on the base) go at once
// across the factory's runs. The full checks use every core, so two at once each take about twice as long.
// webPort: the port of the cockpit page on 127.0.0.1; null = no page, 0 = any free port.
// webHost: the page also over HTTPS in the home network (ADR 0011); null = this machine only,
// 'lan' = the machine's one private address, or a private IPv4 address of this machine.
export const DEFAULTS = { maxParallelChecks: 1, webPort: null, webHost: null };

/**
 * The settings a run gets: the defaults in config.mjs, then local.mjs, then the target file,
 * then the local block with --local. Fields whose default is null or [] get their real type here.
 * loadSettings always sets repo, baseBranch and target; they are optional for callers that pass only the defaults.
 * @typedef {Omit<typeof config, 'owner' | 'ownerName' | 'remoteUrl' | 'runDir' | 'heldOutDir' | 'maxBudgetUsd'
 *   | 'protectedFiles' | 'protectedDirs' | 'testDirs' | 'testSupport' | 'turns' | 'setupHosts'> & {
 *   owner: string, ownerName: string | null, remoteUrl: string | null, runDir: string, heldOutDir: string | null,
 *   setupHosts: string[] | null,
 *   maxBudgetUsd: number | null, turns: Record<string, number>,
 *   protectedFiles: string[], protectedDirs: string[], testDirs: string[], testSupport: string[],
 *   repo?: string, baseBranch?: string, target?: string, maxParallelChecks?: number, webPort?: number | null, webHost?: string | null,
 *   skillsDir?: string, localRun?: boolean, autoMerge?: boolean, planUsageUrl?: string, longStepMs?: [number, number],
 *   local?: { baseUrl?: string, model?: string, env?: Record<string, string> } & Record<string, unknown>,
 * }} Config
 */

// The factory's arguments: one target (or none) and --local. A misspelt option stops it,
// so it never runs on Claude by mistake.
export function parseFactoryArgs(argv) {
  const { values, positionals } = parseArgs({ args: argv, options: { local: { type: 'boolean', default: false } }, allowPositionals: true, strict: true });
  if (positionals.length > 1) throw new Error('one target at a time');
  return { target: positionals[0], local: values.local };
}

// --local: the local block goes over everything, the target too, since its model names
// mean Claude models. claude finds the local server through the environment.
/** @param {Config} cfg @returns {Config} */
function localSettings(cfg) {
  const { baseUrl, ...block } = cfg.local ?? {};
  if (!baseUrl || !block.model) throw new Error('--local needs a local block with baseUrl and model in local.mjs');
  return {
    ...cfg, gateModel: block.model, simpleModel: block.model, ...block, maxBudgetUsd: null, localRun: true,
    env: { ...cfg.env, ANTHROPIC_BASE_URL: baseUrl, ANTHROPIC_AUTH_TOKEN: 'local', // a placeholder; the block's env may set a real key
      ANTHROPIC_DEFAULT_HAIKU_MODEL: block.model, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', ...block.env },
  };
}

async function importTarget(file) {
  try {
    const mod = await import(pathToFileURL(file).href);
    return mod.default ?? mod.settings ?? {};
  } catch (e) { throw new Error(`cannot load settings ${file}: ${e.message}`); }
}

// The target names in a targets folder (targets/<name>.mjs), in name order.
export function targetNames(targetsDir) {
  return existsSync(targetsDir)
    ? readdirSync(targetsDir).filter((f) => f.endsWith('.mjs')).map((f) => f.slice(0, -4)).sort() : [];
}

/**
 * The GitHub repo a git remote points at.
 * @param {string} url an https, ssh or scp-style remote
 * @returns {string | null} `owner/name`, or null when it is not a GitHub remote
 */
export function repoOfRemote(url) {
  const m = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([^/]+\/[^/]+?)(?:\.git)?\/?$/.exec(String(url).trim());
  return m ? m[1] : null;
}

// The file of a target: `arg` is a name, a path to an .mjs file, or nothing when exactly one target exists.
// Throws when there is no such target.
function targetFile(arg, targetsDir) {
  const names = targetNames(targetsDir);
  let file;
  if (arg === undefined) {
    if (!names.length) throw new Error('no targets in targets/');
    if (names.length > 1) throw new Error(`choose a target: ${names.join(', ')} (npm start -- <target>)`);
    file = join(targetsDir, `${names[0]}.mjs`);
  } else if (arg.includes('/') || arg.endsWith('.mjs')) {
    if (arg.endsWith('.mjs') && existsSync(resolve(arg))) file = resolve(arg);
  } else if (NAME.test(arg) && names.includes(arg)) {
    file = join(targetsDir, `${arg}.mjs`);
  }
  if (!file) throw new Error(`unknown target "${arg}". Available: ${names.join(', ') || '(none)'}`);
  return file;
}

// One target per factory: `arg` is a target name (targets/<name>.mjs), a path to
// an .mjs file, or nothing when exactly one target exists. Its fields go on top
// of the shared defaults in config.mjs.
/**
 * Reads local.mjs and one target file over the shared defaults.
 * @param {string | undefined} arg
 * @param {{ factoryRoot: string, targetsDir?: string, local?: boolean }} opts
 * @returns {Promise<Config>} throws when the target is unknown or a required field is missing
 */
export async function loadSettings(arg, { factoryRoot, targetsDir = join(factoryRoot, 'targets'), local: isLocal = false }) {
  const file = targetFile(arg, targetsDir);
  const target = basename(file, '.mjs');
  // Your own settings (owner, Node folder, …) in a git-ignored local.mjs: over the shared defaults, under the target.
  const localFile = join(factoryRoot, 'local.mjs');
  const local = existsSync(localFile) ? await importTarget(localFile) : {};
  const merged = { ...DEFAULTS, ...config, ...local, ...(await importTarget(file)), target };
  if (!merged.repo || !merged.baseBranch) throw new Error(`target ${target}: repo and baseBranch are required`);
  if (!merged.owner) throw new Error('owner is not set: put your GitHub login in local.mjs (see "Getting started" in the README)');
  const cfg = isLocal ? localSettings(merged) : merged;
  // 0 or less would make every check run wait forever; a non-number would let them all go at once.
  if (!Number.isInteger(cfg.maxParallelChecks) || cfg.maxParallelChecks < 1) {
    throw new Error(`maxParallelChecks must be a whole number of at least 1, not ${JSON.stringify(cfg.maxParallelChecks) ?? 'undefined'}`);
  }
  // The page must never be reachable from the internet: only a private address in the home network.
  if (cfg.webHost !== null && cfg.webHost !== undefined) {
    if (!isHomeHost(cfg.webHost)) {
      throw new Error(`webHost must be null, 'lan' or a private IPv4 address of this machine (10.x, 172.16-31.x, 192.168.x), not ${JSON.stringify(cfg.webHost)}`);
    }
    if (cfg.webPort === null || cfg.webPort === undefined) throw new Error('webHost needs webPort: set webPort too, or webHost to null');
  }
  // A long command shows no new step while it runs: an idle limit at or under the ceiling would stop it as stuck.
  if (!(cfg.sessionIdleMin > cfg.commandMaxMin)) {
    throw new Error(`sessionIdleMin (${cfg.sessionIdleMin}) must be above commandMaxMin (${cfg.commandMaxMin}): a command that runs prints no new step, so the session would be stopped as stuck. Raise sessionIdleMin in targets/${target}.mjs`);
  }
  const skillsDir = join(factoryRoot, 'skills'); // the skills agents may use, loaded as a plugin
  return { ...cfg, runDir: cfg.runDir ?? join(factoryRoot, 'runs', target), ...(existsSync(skillsDir) ? { skillsDir } : {}) };
}

/**
 * Runs one report for each target a script works on: every target, one named target, or the one
 * whose repo the folder's origin remote points at. A target whose file cannot be loaded, or whose
 * report throws, gets `{ target, error }` and the others still run, one after another.
 * @template R
 * @param {string[]} argv `[]`, `[<target>]` or `['--current']`
 * @param {{ factoryRoot: string, remote: () => Promise<string> }} deps `remote` gives the origin URL; it is called only for --current
 * @param {(cfg: Config) => Promise<R>} reportOf one target's report
 * @returns {Promise<{ ok: boolean, report: (R | { target: string, error: string })[] }>} in name order; ok is false when any target failed
 * @throws when the target is unknown, or --current runs outside a target's folder
 */
export async function forEachTarget(argv, { factoryRoot, remote }, reportOf) {
  const targetsDir = join(factoryRoot, 'targets');
  const load = async (arg, target) => {
    try { return { target, cfg: await loadSettings(arg, { factoryRoot }) }; } catch (e) { return { target, error: e.message }; }
  };
  const all = () => Promise.all(targetNames(targetsDir).map((n) => load(n, n)));
  let chosen;
  if (argv[0] === '--current') {
    const url = await remote();
    const repo = repoOfRemote(url);
    const one = repo === null ? undefined : (await all()).find((t) => t.cfg && same(t.cfg.repo, repo));
    if (!one) throw new Error(`this folder is not a target: ${url || '(no origin remote)'}`);
    chosen = [one];
  } else if (argv[0] !== undefined) {
    chosen = [await load(argv[0], basename(targetFile(argv[0], targetsDir), '.mjs'))];
  } else {
    chosen = await all();
  }
  let ok = true;
  const report = [];
  for (const { target, cfg, error } of chosen) {
    try {
      if (!cfg) throw new Error(error);
      report.push(await reportOf(cfg));
    } catch (e) { ok = false; report.push({ target, error: e.message }); }
  }
  return { ok, report };
}

// 'lan', or an IPv4 address in 10/8, 172.16/12 or 192.168/16: not loopback, not link-local, not public.
function isHomeHost(host) {
  if (host === 'lan') return true;
  return typeof host === 'string' && /^\d+\.\d+\.\d+\.\d+$/.test(host) && isPrivateAddress(host)
    && !host.startsWith('127.') && !host.startsWith('169.254.');
}

/** @param {Pick<Config, 'repo' | 'remoteUrl'>} cfg */
export const cloneUrl = (cfg) => cfg.remoteUrl ?? `https://github.com/${cfg.repo}.git`;
