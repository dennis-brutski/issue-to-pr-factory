// The cockpit page starts with the factory unless webPort is null: a link in the terminal, the live state behind it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { world } from './world.mjs';
import { gate, clean, implement, settled, ok, factoryComments } from './steps.mjs';

const LINK = /cockpit: (http:\/\/127\.0\.0\.1:\d+\/\?t=([0-9a-f]{64}))/;

/** Every file under `dir`, without following links. */
function files(dir) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...files(p));
    else if (e.isFile()) out.push(p);
  }
  return out;
}

/** Reads `state` events from an open stream into `got` until the stream ends. */
async function collect(res, got) {
  const decoder = new TextDecoder();
  let buf = '';
  try {
    for await (const chunk of res.body) {
      buf += decoder.decode(chunk, { stream: true });
      for (let at = buf.indexOf('\n\n'); at >= 0; at = buf.indexOf('\n\n')) {
        const block = buf.slice(0, at);
        buf = buf.slice(at + 2);
        const lines = block.split('\n');
        if (lines.includes('event: state')) got.push(lines.find((l) => l.startsWith('data: ')).slice(6));
      }
    }
  } catch {}
}

test('with webPort set, the terminal prints a link to the cockpit, which streams the run without the token', async () => {
  const w = await world({ settings: { webPort: 0 } });
  try {
    const n = w.issue({ labels: ['agent:implement'] });
    w.script(n, [gate(90), implement({ 'src/a.js': 'export const a = 2;\n' }, 'Change a'), clean]);
    const f = w.start();
    await w.until(() => LINK.test(f.output()), 20000, 'the cockpit line');
    const [, link, token] = /** @type {RegExpMatchArray} */ (LINK.exec(f.output()));
    const hello = await fetch(link, { redirect: 'manual' });
    assert.equal(hello.status, 302);
    const cookie = hello.headers.get('set-cookie')?.split(';')[0];
    assert.match(cookie ?? '', /^cockpit=/);
    const stream = await fetch(new URL('/api/events', link), { headers: { cookie: /** @type {string} */ (cookie) } });
    assert.equal(stream.status, 200);
    /** @type {string[]} */
    const got = [];
    const reading = collect(stream, got);
    const runOf = (data) => JSON.parse(data).runs.find((r) => r.issue === n);
    await w.until(() => got.some((d) => runOf(d)?.status === 'done'), 20000, 'a state with the run done');
    assert.ok(got.some((d) => runOf(d)?.stage === 'implement'), 'a state shows the run in stage implement');
    await w.until(settled(w, n, 'agent:done'), 20000, 'agent:done');
    f.signal('SIGINT'); await f.exited;
    await reading;
    for (const d of got) assert.ok(!d.includes(token), 'a state event holds the token');
    for (const file of files(w.runDir)) {
      if (statSync(file).size > 5_000_000) continue;
      assert.ok(!readFileSync(file).includes(token), `${file} holds the token`);
    }
  } finally { w.close(); }
});

test('without webPort no cockpit line is printed', async () => {
  const w = await world();
  try {
    const f = w.start();
    await w.until(() => /factory started/.test(f.output()) && /eligible/.test(f.output()), 20000, 'the first poll');
    assert.doesNotMatch(f.output(), /cockpit:/);
    f.signal('SIGINT'); await f.exited;
  } finally { w.close(); }
});

test('a port in use gives a warning and the page starts on a free port instead', async () => {
  const taken = createServer();
  await new Promise((ok) => taken.listen(0, '127.0.0.1', () => ok(undefined)));
  const port = /** @type {import('node:net').AddressInfo} */ (taken.address()).port;
  const w = await world({ settings: { webPort: port } });
  try {
    const n = w.issue({ labels: ['agent:implement'] });
    w.script(n, [gate(90), implement({ 'src/a.js': 'export const a = 2;\n' }, 'Change a'), clean]);
    const f = w.start();
    await w.until(() => LINK.test(f.output()), 20000, 'the cockpit line');
    assert.match(f.output(), new RegExp(`warning: cockpit port ${port} is in use: it runs on a free port instead`));
    const [, link] = /** @type {RegExpMatchArray} */ (LINK.exec(f.output()));
    assert.notEqual(Number(new URL(link).port), port);
    assert.equal((await fetch(link, { redirect: 'manual' })).status, 302);
    await w.until(settled(w, n, 'agent:done'), 20000, 'agent:done');
    f.signal('SIGINT'); await f.exited;
  } finally {
    w.close();
    taken.close();
  }
});

test('without a webPort setting the cockpit starts all the same', async () => {
  const w = await world({ settings: { webPort: undefined } }); // dropped from the settings file: the default applies
  try {
    const f = w.start();
    await w.until(() => LINK.test(f.output()), 20000, 'the cockpit line');
    const [, link] = /** @type {RegExpMatchArray} */ (LINK.exec(f.output()));
    assert.equal((await fetch(link, { redirect: 'manual' })).status, 302);
    f.signal('SIGINT'); await f.exited;
  } finally { w.close(); }
});

test('a webHost no interface has gives a warning and the page runs on 127.0.0.1 only', async () => {
  const w = await world({ settings: { webPort: 0, webHost: '10.255.255.254' } });
  try {
    const f = w.start();
    await w.until(() => LINK.test(f.output()), 20000, 'the cockpit line');
    assert.match(f.output(), /warning: cockpit not on the home network: no network interface has 10\.255\.255\.254/);
    assert.doesNotMatch(f.output(), /cockpit \(home network\)|certificate fingerprint/);
    const [, link] = /** @type {RegExpMatchArray} */ (LINK.exec(f.output()));
    assert.equal((await fetch(link, { redirect: 'manual' })).status, 302);
    f.signal('SIGINT'); await f.exited;
  } finally { w.close(); }
});

test('POST /api/runs/<n>/stop from the page stops the session, and the run parks with "stopped by you", as k does', async () => {
  const w = await world({ settings: { webPort: 0 } });
  try {
    const n = w.issue({ labels: ['agent:implement'] });
    w.script(n, [gate(90), { session: 'implement', placeholders: true, hang: true, output: ok('x') }]);
    const f = w.start();
    await w.until(() => LINK.test(f.output()), 20000, 'the cockpit line');
    const [, link] = /** @type {RegExpMatchArray} */ (LINK.exec(f.output()));
    const cookie = /** @type {string} */ ((await fetch(link, { redirect: 'manual' })).headers.get('set-cookie')?.split(';')[0]);
    await w.until(() => w.claudeCalls().some((c) => c.session === 'implement'), 20000, 'the implement session');
    const origin = new URL(link).origin;
    const stop = () => fetch(new URL(`/api/runs/${n}/stop`, link), {
      method: 'POST', body: '{}', headers: { cookie, origin, 'content-type': 'application/json' },
    });
    // The session may take a moment to register its stopper after it starts.
    let res = await stop();
    for (let i = 0; res.status === 409 && i < 50; i++) {
      await new Promise((r) => setTimeout(r, 200));
      res = await stop();
    }
    assert.equal(res.status, 200, await res.clone().text());
    assert.deepEqual(await res.json(), { stopped: n });
    await w.until(settled(w, n, 'agent:needs-human'), 20000, 'agent:needs-human');
    assert.match(factoryComments(w, n).at(-1).body, /stopped by you during the implement session/i);
    assert.match(f.output(), new RegExp(`#${n}\\s+│ cockpit: stopped`));
    f.signal('SIGINT'); await f.exited;
  } finally { w.close(); }
});

test('POST /api/items/<n>/retry with an answer posts it, removes agent:needs-human, and the next poll runs the issue again', async () => {
  const w = await world({ settings: { webPort: 0 } });
  try {
    const n = w.issue({ labels: ['agent:implement'] });
    w.script(n, [gate(90), { ...implement({ 'src/a.js': 'export const a = 2;\n' }, 'Change a'), output: { status: 'incomplete', summary: 'x', detail: 'not yet' } }]);
    const f = w.start();
    await w.until(() => LINK.test(f.output()), 20000, 'the cockpit line');
    await w.until(settled(w, n, 'agent:needs-human'), 20000, 'the park');
    const [, link] = /** @type {RegExpMatchArray} */ (LINK.exec(f.output()));
    const cookie = /** @type {string} */ ((await fetch(link, { redirect: 'manual' })).headers.get('set-cookie')?.split(';')[0]);
    w.script(n, [gate(90), { session: 'implement', output: ok('Change a') }, clean]);
    const res = await fetch(new URL(`/api/items/${n}/retry`, link), {
      method: 'POST', body: JSON.stringify({ answer: 'Use 2, as the issue says.' }),
      headers: { cookie, origin: new URL(link).origin, 'content-type': 'application/json' },
    });
    assert.equal(res.status, 200, await res.clone().text());
    assert.deepEqual(await res.json(), { retried: n });
    assert.ok(w.item(n).comments.some((c) => c.author === w.state().login && c.body === 'Use 2, as the issue says.'), 'the answer is on the issue');
    assert.ok(!w.item(n).labels.includes('agent:needs-human'));
    await w.until(settled(w, n, 'agent:done'), 20000, 'agent:done after the retry');
    assert.equal(w.claudeCalls().filter((c) => c.issue === n && c.session === 'implement').length, 2);
    assert.match(f.output(), new RegExp(`#${n}\\s+│ cockpit: retried, with an answer`));
    f.signal('SIGINT'); await f.exited;
  } finally { w.close(); }
});

// ADR 0007 from the page: the owner reads the protected diff from the factory's clone, then approves that commit.
test('GET /api/items/<n>/setup-diff shows the protected change, and POST /api/items/<n>/approve-setup with its sha lets the next run run setup', async () => {
  const w = await world({ settings: { webPort: 0 } });
  try {
    const n = w.issue({ labels: ['agent:implement'] });
    const lock = `${JSON.stringify({ name: 'demo', version: '1.0.0', lockfileVersion: 3, requires: true, packages: { '': { name: 'demo', version: '1.0.1' } } }, null, 2)}\n`;
    w.script(n, [gate(90), { session: 'implement', write: { 'package-lock.json': lock, 'src/a.js': 'export const a = 2;\n' }, commit: 'Bump the lockfile',
      output: { status: 'incomplete', summary: 'Stuck', detail: 'Ran out of ideas' } }]);
    const f = w.start();
    await w.until(() => LINK.test(f.output()), 20000, 'the cockpit line');
    await w.until(settled(w, n, 'agent:needs-human'), 20000, 'the first park');
    const dir = join(w.runDir, 'worktrees', `issue-${n}`);
    rmSync(join(dir, 'node_modules'), { recursive: true, force: true });
    w.unlabel(n, 'agent:needs-human');
    await w.until(() => factoryComments(w, n).length === 2 && settled(w, n, 'agent:needs-human')(), 20000, 'the stop before setup');
    const sha = /\napprove protected setup ([0-9a-f]{40})\n/.exec(factoryComments(w, n).at(-1).body)?.[1];
    assert.ok(sha);

    const [, link] = /** @type {RegExpMatchArray} */ (LINK.exec(f.output()));
    const cookie = /** @type {string} */ ((await fetch(link, { redirect: 'manual' })).headers.get('set-cookie')?.split(';')[0]);
    const got = await fetch(new URL(`/api/items/${n}/setup-diff`, link), { headers: { cookie } });
    assert.equal(got.status, 200, await got.clone().text());
    const { sha: shown, files, diff } = await got.json();
    assert.equal(shown, sha);
    assert.deepEqual(files, ['protected file changed: package-lock.json']);
    assert.match(diff, /^diff --git a\/package-lock\.json b\/package-lock\.json$/m);
    assert.match(diff, /\+ {6}"version": "1\.0\.1"/);
    assert.doesNotMatch(diff, /src\/a\.js/);

    w.script(n, [gate(90), { session: 'implement', output: { status: 'incomplete', summary: 'Stuck', detail: 'Still no ideas' } }]);
    const res = await fetch(new URL(`/api/items/${n}/approve-setup`, link), {
      method: 'POST', body: JSON.stringify({ sha }), headers: { cookie, origin: new URL(link).origin, 'content-type': 'application/json' },
    });
    assert.equal(res.status, 200, await res.clone().text());
    assert.deepEqual(await res.json(), { approvedSetup: n, sha });
    assert.ok(w.item(n).comments.some((c) => c.author === w.state().login && c.body === `approve protected setup ${sha}`), 'the approval is on the issue');
    // Run 3 stops again for its own reason; what counts is that setup ran first.
    await w.until(() => factoryComments(w, n).length === 3 && settled(w, n, 'agent:needs-human')(), 20000, 'the third park');
    assert.match(factoryComments(w, n).at(-1).body, /Still no ideas/);
    assert.ok(existsSync(join(dir, 'node_modules')), 'setup ran after the approval');
    assert.match(f.output(), new RegExp(`#${n}\\s+│ cockpit: approved setup for ${sha.slice(0, 7)}`));
    f.signal('SIGINT'); await f.exited;
  } finally { w.close(); }
});

test('GET /api/history and /api/history/<n> show a past run with its sessions, stage, stop and the wait for the owner', async () => {
  const w = await world({ settings: { webPort: 0 } });
  try {
    const n = w.issue({ labels: ['agent:implement'] });
    w.script(n, [gate(90), { ...implement({ 'src/a.js': 'export const a = 2;\n' }, 'Change a'), output: { status: 'incomplete', summary: 'x', detail: 'not yet' } }]);
    const f = w.start();
    await w.until(() => LINK.test(f.output()), 20000, 'the cockpit line');
    await w.until(settled(w, n, 'agent:needs-human'), 20000, 'the park');
    const [, link] = /** @type {RegExpMatchArray} */ (LINK.exec(f.output()));
    const cookie = /** @type {string} */ ((await fetch(link, { redirect: 'manual' })).headers.get('set-cookie')?.split(';')[0]);

    const list = await fetch(new URL('/api/history?stage=implement', link), { headers: { cookie } });
    assert.equal(list.status, 200, await list.clone().text());
    const { runs } = await list.json();
    assert.deepEqual(runs.map((r) => [r.issue, r.index, r.stage, r.outcome.kind, r.sessionCount]), [[n, 1, 'implement', 'stopped', 2]]);

    const one = await fetch(new URL(`/api/history/${n}`, link), { headers: { cookie } });
    assert.equal(one.status, 200, await one.clone().text());
    const [run] = (await one.json()).runs;
    assert.deepEqual(run.sessions.map((s) => [s.name, s.seq, s.confidence]), [['gate', 1, 90], ['implement', 2, null]]);
    assert.deepEqual(run.steps.map((s) => [s.step, s.stage]), [['setup', 'implement']]);
    assert.equal(run.outcome.label, 'agent could not finish');
    assert.equal(run.waits.length, 1);
    assert.equal(run.waits[0].to, null);
    assert.equal((await fetch(new URL(`/api/history/${n + 100}`, link), { headers: { cookie } })).status, 404);
    f.signal('SIGINT'); await f.exited;
  } finally { w.close(); }
});

test('GET /api/settings and /api/access answer from the running factory: its settings without secrets, and its address', async () => {
  const w = await world({ settings: { webPort: 0, pollSec: 3600, env: { SOME_TOKEN: 'hidden-value' } } });
  try {
    const f = w.start();
    await w.until(() => LINK.test(f.output()), 20000, 'the cockpit line');
    const [, link] = /** @type {RegExpMatchArray} */ (LINK.exec(f.output()));
    const cookie = /** @type {string} */ ((await fetch(link, { redirect: 'manual' })).headers.get('set-cookie')?.split(';')[0]);
    const res = await fetch(new URL('/api/settings', link), { headers: { cookie } });
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.doesNotMatch(text, /hidden-value/);
    const { settings } = JSON.parse(text);
    assert.deepEqual(settings.find((s) => s.key === 'pollSec'), { key: 'pollSec', value: 3600, source: 'target', editable: true, applies: 'now', fileValue: 3600 });
    assert.equal(settings.find((s) => s.key === 'env').value.SOME_TOKEN, '…');
    const access = await fetch(new URL('/api/access', link), { headers: { cookie } });
    assert.deepEqual(await access.json(), { local: new URL(link).origin, home: null, homeLink: null, fingerprint: null });
    f.signal('SIGINT'); await f.exited;
  } finally { w.close(); }
});

/** A web/ folder in `dir` whose dist/index.html is older than a file in src/. */
function staleWeb(dir) {
  const web = join(dir, 'web');
  mkdirSync(join(web, 'dist'), { recursive: true }); mkdirSync(join(web, 'src', 'parts'), { recursive: true });
  writeFileSync(join(web, 'index.html'), '<div id="root"></div>\n');
  writeFileSync(join(web, 'src', 'parts', 'a.tsx'), 'export const a = 1;\n');
  writeFileSync(join(web, 'dist', 'index.html'), '<p>old</p>\n');
  const old = new Date(Date.now() - 3_600_000);
  utimesSync(join(web, 'dist', 'index.html'), old, old);
  utimesSync(join(web, 'index.html'), old, old);
  return web;
}

const STALE = /warning: the cockpit page is older than web\/src: run npm --prefix web run build/;

test('with webPort set, a cockpit page built before its source is a warning at start', async () => {
  const w = await world({ settings: { webPort: 0 } });
  process.env.FACTORY_WEB_DIR = staleWeb(w.dir);
  try {
    const f = w.start();
    await w.until(() => LINK.test(f.output()), 20000, 'the cockpit line');
    assert.match(f.output(), STALE);
    f.signal('SIGINT'); await f.exited;
  } finally { delete process.env.FACTORY_WEB_DIR; w.close(); }
});

test('without webPort an old cockpit page build is no warning', async () => {
  const w = await world();
  process.env.FACTORY_WEB_DIR = staleWeb(w.dir);
  try {
    const f = w.start();
    await w.until(() => /factory started/.test(f.output()) && /eligible/.test(f.output()), 20000, 'the first poll');
    assert.doesNotMatch(f.output(), STALE);
    f.signal('SIGINT'); await f.exited;
  } finally { delete process.env.FACTORY_WEB_DIR; w.close(); }
});
