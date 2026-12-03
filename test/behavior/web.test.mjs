// The cockpit page starts with the factory when webPort is set: a link in the terminal, the live state behind it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { readdirSync, readFileSync, statSync } from 'node:fs';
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

test('a port in use gives a warning and the factory runs on without the page', async () => {
  const taken = createServer();
  await new Promise((ok) => taken.listen(0, '127.0.0.1', () => ok(undefined)));
  const port = /** @type {import('node:net').AddressInfo} */ (taken.address()).port;
  const w = await world({ settings: { webPort: port } });
  try {
    const n = w.issue({ labels: ['agent:implement'] });
    w.script(n, [gate(90), implement({ 'src/a.js': 'export const a = 2;\n' }, 'Change a'), clean]);
    const f = w.start();
    await w.until(settled(w, n, 'agent:done'), 20000, 'agent:done');
    assert.match(f.output(), /warning: cockpit could not start/);
    assert.doesNotMatch(f.output(), /cockpit: http/);
    f.signal('SIGINT'); await f.exited;
  } finally {
    w.close();
    taken.close();
  }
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
