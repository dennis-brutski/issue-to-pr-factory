#!/usr/bin/env node
// Start: npm start [-- <target>], or npm run start:local [<target>]    Stop: Ctrl-C or the cockpit's Stop factory (finish running work), again (kill now).
import { mkdirSync, readdirSync, statSync } from 'node:fs';
import { homedir, networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSettings, cloneUrl, parseFactoryArgs } from './lib/settings.mjs';
import { run, children, killGroup } from './lib/exec.mjs';
import * as gh from './lib/github.mjs';
import { workspace } from './lib/workspace.mjs';
import { runAgent } from './lib/agent.mjs';
import { planUsage } from './lib/plan.mjs';
import { runChecks, runSetup, runTestFiles } from './lib/checks.mjs';
import { runItem } from './lib/stages.mjs';
import { runBoard } from './lib/runs.mjs';
import { downloadImage } from './lib/images.mjs';
import { slots } from './lib/slots.mjs';
import { recover, tickTargets, cleanup, reportMerged, clearClosedStops, acquireLock, preflight, pollLine, loopState } from './lib/loop.mjs';
import { driftWarnings, configuredPaths, firewallLine, pollText, portTakenWarning, setupNetworkWarning, staleBuildWarning } from './lib/startup.mjs';
import { look, paint } from './lib/look.mjs';
import { screen } from './lib/screen.mjs';
import { terminalLog } from './lib/live.mjs';
import { cockpit } from './lib/cockpit.mjs';
import { factoryStarted, stopping as stoppingLine, finishing, stopped, warning, targetLog } from './lib/log-lines.mjs';
import { startWeb } from './lib/web.mjs';
import { targetCockpit, cockpitTargets } from './lib/cockpit-api.mjs';
import { BACKLOG } from './lib/ready.mjs';
import { newToken } from './lib/web-auth.mjs';
import { homeNetwork } from './lib/cert.mjs';
/** @import { Config } from './lib/settings.mjs' */

const cannotRun = (why) => { const msg = `factory cannot run: ${why}`; const { icon, tone } = look(msg); console.error(paint(`${icon} ${msg}`, tone, process.stderr)); };

const factoryRoot = dirname(fileURLToPath(import.meta.url));
// FACTORY_WEB_DIR: the cockpit page's folder instead of web/. Only the behaviour tests set it.
const webDir = process.env.FACTORY_WEB_DIR || join(factoryRoot, 'web');

// When a file was last changed, or null when it is missing.
const changedAt = (file) => statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? null;
// Every file under web/<dir>, or none when it is missing.
const filesUnder = (dir) => {
  const at = join(webDir, dir);
  return statSync(at, { throwIfNoEntry: false })?.isDirectory() ? readdirSync(at, { recursive: true, encoding: 'utf8' }).map((f) => join(at, f)) : [];
};
// The newest change among what the page build reads: src/ but its *.test.ts files, public/, index.html, vite.config.ts and package.json.
const sourceChangedAt = () => {
  const files = [
    ...['index.html', 'vite.config.ts', 'package.json'].map((f) => join(webDir, f)),
    ...filesUnder('src').filter((f) => !f.endsWith('.test.ts')),
    ...filesUnder('public'),
  ];
  return Math.max(0, ...files.map((f) => statSync(f, { throwIfNoEntry: false })).filter((s) => s?.isFile()).map((s) => s.mtimeMs));
};
/** @type {Config} */
let cfg;
let args, settings, warnings, factoryWarnings;
// settings: what the cockpit's settings page shows and resets to; changes there go on cfg itself.
try {
  args = parseFactoryArgs(process.argv.slice(2));
  // FACTORY_PAGE_DIR: where local.web.json lives instead of the factory folder. Only the behaviour tests set it,
  // so the owner's page settings never go over a test world's target.
  const pageDir = process.env.FACTORY_PAGE_DIR || factoryRoot;
  const read = await readSettings(args.target, { factoryRoot, pageDir, local: args.local });
  ({ cfg, warnings, factoryWarnings } = read);
  settings = { dir: pageDir, file: read.file, layers: read.layers };
} catch (e) { cannotRun(e.message); process.exit(1); }
const root = cfg.runDir;
// What the factory does by itself goes out as its bot: gh in the bot's folder, and pushes with the bot's credentials.
// What the person does on the cockpit goes through their own gh login (`gh`). Without a bot both are the person's.
const botGh = gh.asBot(cfg.botGhDir);
const ws = workspace({ root, url: cloneUrl(cfg), base: cfg.baseBranch, botGhDir: cfg.botGhDir }); // checks the clone before each git command
const show = screen({ repo: cfg.repo, columns: process.stdout.columns, stream: process.stdout, now: Date.now, pollSec: () => cfg.pollSec }); // read each poll: the cockpit may change it
// Every run from its start until it ends (lib/runs.mjs), so a fatal error can halt them all: after it, runs start no more sessions.
// Made before the footer, so its `k` always finds the board; log is read only when the board logs.
const board = runBoard({ cfg, gh: botGh, log: (m) => aboutTarget(m) });
// On a terminal the footer goes under the log, and Ctrl-C arrives as a key: it does what SIGINT does.
const out = terminalLog({ show, out: process.stdout, input: process.stdin, env: process.env, stop: board.stop, onInterrupt: process.emit.bind(process, 'SIGINT') });
process.on('exit', () => out.close()); // also after a crash or process.exit: the terminal goes back to normal
// The cockpit page's state, fed every log line; the page itself starts after `factory started`, unless webPort is null.
const view = cockpit({ repo: cfg.repo, pollSec: () => cfg.pollSec }); // read at each check line, like the terminal's
/** @type {Awaited<ReturnType<typeof startWeb>> | null} */
let web = null;
const log = (msg) => { if (view.feed(msg, Date.now())) web?.changed(); const line = show(new Date().toTimeString().slice(0, 8), msg); if (line !== null) out.print(line); };
// Lines about the target or one of its issues name it first; the factory's own lines go to log.
const aboutTarget = targetLog(cfg.target, log);
// Read once: which version of the factory built each pull request.
const head = await run('git', ['-C', factoryRoot, 'describe', '--tags', '--always', '--dirty']);
const factoryCommit = head.code === 0 && head.stdout.trim() ? head.stdout.trim() : 'unknown';
// Parallel runs take turns at their check runs, cfg.maxParallelChecks at a time.
// stopping: once Ctrl-C or SIGTERM came, a poll starts no more runs.
// downloadImage: images attached to an issue, fetched here, outside the sandbox, for the agents to Read.
// runDeps is what one run needs (Deps in lib/stages.mjs). The loop gets its own, with runItem already given runDeps.
const usage = () => planUsage({ url: cfg.planUsageUrl });
// Shared by every target: one CPU for the check runs, one plan, one maxParallel (read each poll: the cockpit may change it).
const checkSlots = slots(cfg.maxParallelChecks);
const shared = { maxParallel: () => cfg.maxParallel, factoryLog: log, planUsage: usage, stopping: () => stopping };
const runDeps = { cfg, root, log: aboutTarget, gh: botGh, ws, runAgent, runSetup, runChecks, runTestFiles, factoryCommit, board, checkSlots,
  downloadImage, planUsage: usage };
// One bundle per target (lib/loop.mjs): its settings, gh, workspace, board and runs. One target for now: the one asked for.
const bundles = [{ cfg, log: aboutTarget, gh: botGh, ws, board, running: new Map(), runItem: (item, stage, port) => runItem(item, stage, runDeps, port) }];
const loopDeps = { ...shared, ...bundles[0], ownerGh: gh, run };

let release;
try { mkdirSync(root, { recursive: true }); release = acquireLock(join(root, 'factory.lock')); } catch (e) { console.error(e.message); process.exit(1); }

// How many runs go on now, in every target.
const runningCount = () => bundles.reduce((n, b) => n + b.running.size, 0);
const state = loopState(); // the usage-limit wait and the issues that waited, kept between polls
let stopping = false, wake = () => {};
// After a fatal error, how long runs get to park and say why on GitHub before the factory kills what is left.
const WRAP_UP_MS = 15_000;
/** @type {(ms: number) => Promise<void>} */
const sleep = (ms) => new Promise((resolve) => { const t = setTimeout(resolve, ms); wake = () => { clearTimeout(t); resolve(); }; });

// Kills every child process, frees the lock and exits at once. Items left agent:in-progress are re-queued by recover() on the next start.
const killNow = (code) => {
  for (const child of children) killGroup(child);
  release();
  process.exit(code);
};

// Ctrl-C, SIGTERM and the cockpit's stop button share this: the first lets running work finish, the next kills it.
const interrupt = () => {
  if (stopping) {
    log('killing running agents');
    killNow(130);
  }
  stopping = true;
  log(runningCount() ? finishing(runningCount()) : stoppingLine());
  wake();
};
process.on('SIGINT', interrupt);
process.on('SIGTERM', () => process.emit('SIGINT'));

try {
  for (const w of factoryWarnings) log(warning(w));
  for (const w of warnings) aboutTarget(warning(w));
  // Copies a killed run left during its held-out checks. The lock is held, so none of them is in use (ADR 0009).
  ws.removeLeftoverCopies();
  await preflight(loopDeps);
  await ws.ensureClone();
  if (!(await ws.hasRemoteBranch())) throw new Error(`base branch "${cfg.baseBranch}" not found on ${cfg.repo}`);
  const onBase = await ws.pathsOnBase();
  // A path the base branch ignores is meant to be missing, like targets/ in the factory itself.
  const ignored = await ws.ignoredOnBase(configuredPaths(cfg).filter((p) => !onBase.has(p)));
  for (const w of driftWarnings(cfg, (p) => onBase.has(p) || ignored.has(p))) aboutTarget(warning(w));
  const network = setupNetworkWarning(cfg);
  if (network) aboutTarget(warning(network));
  const labels = await botGh.listLabels(cfg);
  for (const l of [...Object.values(cfg.triggers), ...Object.values(cfg.states), BACKLOG])
    if (!labels.includes(l)) { await botGh.createLabel(cfg, l); aboutTarget(`created label ${l}`); }
  await recover(loopDeps);
  log(factoryStarted(`for ${cfg.repo} (${cfg.target}${args.local ? `, local: ${cfg.model}` : ''}) at ${factoryCommit} — polling every ${pollText(cfg.pollSec)}, up to ${cfg.maxParallel} at a time`));
  if (cfg.webPort !== null) {
    try {
      const stale = staleBuildWarning(changedAt(join(webDir, 'dist', 'index.html')), sourceChangedAt());
      if (stale) log(warning(stale));
      // With webHost set, the page also goes over HTTPS in the home network; without an address or certificate
      // there, a warning, and it stays on 127.0.0.1.
      const home = cfg.webHost ? homeNetwork(cfg.webHost, { interfaces: networkInterfaces(), dir: join(homedir(), '.config', 'issue-to-pr-factory', 'cockpit'), now: Date.now() }) : null;
      if (home?.error) log(warning(`cockpit not on the home network: ${home.error}`));
      const token = newToken();
      // The kill waits a moment, so the page gets its answer before the factory exits.
      const stopFactory = () => {
        if (!stopping) { interrupt(); return 'finish'; }
        setTimeout(interrupt, 200);
        return 'kill';
      };
      // One set of routes per target, with its own settings, board and workspace; the person's own gh for every one.
      const access = () => web && { url: web.url, lanUrl: web.lanUrl, lanLink: web.lanLink, fingerprint: home?.fingerprint ?? null };
      const routes = cockpitTargets({ targets: bundles.map((b) => ({ cfg: b.cfg,
        ...targetCockpit({ cfg: b.cfg, gh, board: b.board, log: b.log, factoryLog: log, ws: b.ws, settings, stopFactory, access }) })) });
      const start = (port) => startWeb({ port, state: view.state, dist: join(webDir, 'dist'), token, lan: home?.lan ?? undefined, routes, log });
      // One factory runs per target, so a second one finds the port taken: it takes a free port instead.
      web = await start(cfg.webPort).catch((e) => {
        if (e.code !== 'EADDRINUSE' || cfg.webPort === 0) throw e;
        log(warning(portTakenWarning(cfg)));
        return start(0);
      });
      out.print(`cockpit: ${web.link}`); // printed, never logged: the link holds the token, and the log feeds the page's state
      if (web.lanLink !== null) {
        out.print(`cockpit (home network): ${web.lanLink}`);
        out.print(`certificate fingerprint: ${home?.fingerprint}`);
        out.print(firewallLine(new URL(web.lanLink).hostname, Number(new URL(web.url).port))); // both listen on the same port
      } else if (web.lanError !== null) log(warning(`cockpit not on the home network: ${web.lanError}`));
    } catch (e) { log(warning(e.message)); }
  }
  while (!stopping) {
    // Every target at the same time: a slow one does not slow the others' cleanup. tickTargets waits for all of
    // them, though, so one that hangs stops every target from starting runs (see the limit in tickTargets).
    await Promise.all(bundles.map(async (b) => {
      await b.ws.checkClone(); // a session may have planted config: stop the whole factory, not just one run
      await cleanup(b, b.running);
      await reportMerged(b); // says on each auto-merged pull request GitHub merged that it did, once
      await clearClosedStops(b, b.running); // a closed issue or pull request needs nothing from the owner any more
    }));
    const started = await tickTargets(shared, bundles, state);
    // After every poll, so the screen always says when the next one comes.
    const line = await pollLine(loopDeps, runningCount(), started.length, state);
    if (line) log(line);
    if (!stopping) await sleep(cfg.pollSec * 1000); // Ctrl-C during the poll: wake() had no sleep to end
  }
  await Promise.all(bundles.flatMap((b) => [...b.running.values()]));
  log(stopped());
} catch (e) {
  out.close();
  cannotRun(e.message);
  // Runs still going would carry on after the lock is free, where a second factory could take the same issues.
  // So the factory first parks every running issue itself (agent:needs-human and a comment with the error),
  // also runs between sessions, then stops each run's session and waits for the runs to end.
  // A run's own stop path (git, then gh) may be slow, so it says nothing more once parked.
  // What has not wrapped up after WRAP_UP_MS is killed, and recover() re-queues its item on the next start.
  stopping = true;
  const wrapUp = async () => {
    await Promise.all(bundles.map((b) => b.board.halt(e.message)));
    await Promise.all(bundles.flatMap((b) => [...b.running.values()]));
  };
  await Promise.race([wrapUp(), new Promise((resolve) => setTimeout(resolve, WRAP_UP_MS))]);
  killNow(1);
} finally {
  out.close();
  await web?.close();
  release();
}
