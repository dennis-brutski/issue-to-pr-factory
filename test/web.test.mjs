import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { selfSigned } from '../lib/cert.mjs';
import { startWeb } from '../lib/web.mjs';
import { tempDir } from './fakes/tmp.mjs';

const token = 'b'.repeat(64);
const cookie = `cockpit=${token}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** @returns {import('../lib/cockpit-types.mjs').CockpitState} */
const fresh = () => ({ repo: 'o/r', phase: 'running', warnings: [], poll: null, runs: [] });

/** A server on any free port, with an empty dist inside a parent that holds a package.json. */
async function serve(t, { index = null } = {}) {
  const root = tempDir('web-');
  writeFileSync(join(root, 'package.json'), '{"secret":true}');
  const dist = join(root, 'dist');
  mkdirSync(dist);
  if (index !== null) writeFileSync(join(dist, 'index.html'), index);
  let current = fresh();
  const web = await startWeb({ port: 0, state: () => current, dist, token });
  t.after(() => web.close());
  return { web, dist, set: (s) => { current = s; }, state: () => current };
}

/** Reads `event: state` messages from an open stream, one per call to `next(ms)`; null on timeout. */
function events(res) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  /** @type {Promise<any> | null} */
  let pending = null;
  const read = () => (pending ??= reader.read().finally(() => { pending = null; }));
  return {
    async next(ms = 600) {
      const until = Date.now() + ms;
      for (;;) {
        const at = buf.indexOf('\n\n');
        if (at >= 0) {
          const block = buf.slice(0, at);
          buf = buf.slice(at + 2);
          const lines = block.split('\n');
          const event = lines.find((l) => l.startsWith('event: '))?.slice(7);
          const data = lines.find((l) => l.startsWith('data: '))?.slice(6);
          if (event === undefined) continue;
          return { event, data: JSON.parse(data ?? 'null') };
        }
        const left = until - Date.now();
        if (left <= 0) return null;
        const got = await Promise.race([read(), sleep(left).then(() => null)]);
        if (got === null) return null;
        if (got.done) return null;
        buf += decoder.decode(got.value, { stream: true });
      }
    },
    cancel: () => reader.cancel().catch(() => {}),
  };
}

/** A GET with a raw path, so dots are not normalised away. */
function raw(url, path) {
  const { port } = new URL(url);
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, headers: { cookie } }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'], body }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('the url is on 127.0.0.1 and the link adds the token', async (t) => {
  const { web } = await serve(t);
  assert.match(web.url, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.notEqual(web.url, 'http://127.0.0.1:0');
  assert.equal(web.link, `${web.url}/?t=${token}`);
});

test('the link redirects and sets the cookie; the cookie then opens the page', async (t) => {
  const { web } = await serve(t);
  const res = await fetch(web.link, { redirect: 'manual' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/');
  assert.match(res.headers.get('set-cookie') ?? '', new RegExp(`cockpit=${token}`));
  const page = await fetch(`${web.url}/`, { headers: { cookie } });
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type') ?? '', /text\/html/);
});

test('the page without the cookie is 401 JSON', async (t) => {
  const { web } = await serve(t);
  const res = await fetch(`${web.url}/`, { redirect: 'manual' });
  assert.equal(res.status, 401);
  assert.match(res.headers.get('content-type') ?? '', /application\/json/);
  const body = await res.json();
  assert.equal(typeof body.error, 'string');
});

test('a built index.html is served', async (t) => {
  const { web } = await serve(t, { index: '<p>built</p>' });
  const res = await fetch(`${web.url}/`, { headers: { cookie } });
  assert.equal(await res.text(), '<p>built</p>');
});

test('other built files are served with their type', async (t) => {
  const { web, dist } = await serve(t, { index: '<p>built</p>' });
  mkdirSync(join(dist, 'assets'));
  writeFileSync(join(dist, 'assets', 'app.js'), 'console.log(1)');
  const res = await fetch(`${web.url}/assets/app.js`, { headers: { cookie } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /javascript/);
  assert.equal(await res.text(), 'console.log(1)');
});

test('without a build the bare page is served', async (t) => {
  const { web } = await serve(t);
  const res = await fetch(`${web.url}/`, { headers: { cookie } });
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /EventSource\('\/api\/events'\)/);
  assert.match(html, /the full page is not built: run <code>npm run build<\/code> in <code>web\/<\/code>/);
});

test('anything else is 404 JSON', async (t) => {
  const { web } = await serve(t);
  for (const path of ['/nope.js', '/api/nope', '/assets']) {
    const res = await fetch(`${web.url}${path}`, { headers: { cookie } });
    assert.equal(res.status, 404, path);
    assert.match(res.headers.get('content-type') ?? '', /application\/json/);
    assert.deepEqual(await res.json(), { error: 'not found' });
  }
});

test('the stream sends the state on connect and one event for a burst of changes', async (t) => {
  const { web, set, state } = await serve(t);
  const res = await fetch(`${web.url}/api/events`, { headers: { cookie } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /text\/event-stream/);
  const stream = events(res);
  t.after(() => stream.cancel());
  assert.deepEqual(await stream.next(), { event: 'state', data: state() });
  set({ ...fresh(), phase: 'stopping', warnings: ['x'] });
  for (let i = 0; i < 5; i++) web.changed();
  assert.deepEqual(await stream.next(600), { event: 'state', data: state() });
  assert.equal(await stream.next(400), null);
});

test('the last change is always sent, even inside the wait', async (t) => {
  const { web, set, state } = await serve(t);
  const stream = events(await fetch(`${web.url}/api/events`, { headers: { cookie } }));
  t.after(() => stream.cancel());
  await stream.next();
  web.changed();
  await sleep(50);
  set({ ...fresh(), phase: 'stopped' });
  web.changed();
  assert.deepEqual(await stream.next(600), { event: 'state', data: state() });
});

test('a stream closed by the browser does not break the server', async (t) => {
  const { web } = await serve(t);
  const abort = new AbortController();
  const res = await fetch(`${web.url}/api/events`, { headers: { cookie }, signal: abort.signal });
  const stream = events(res);
  await stream.next();
  abort.abort();
  await sleep(50);
  web.changed();
  await sleep(400);
  const page = await fetch(`${web.url}/`, { headers: { cookie } });
  assert.equal(page.status, 200);
});

test('paths that leave dist are 404', async (t) => {
  const { web } = await serve(t);
  for (const path of ['/../package.json', '/%2e%2e/package.json', '/..%2fpackage.json']) {
    const res = await raw(web.url, path);
    assert.equal(res.status, 404, path);
    assert.doesNotMatch(res.body, /secret/, path);
  }
});

test('a port already in use rejects with a plain message', async (t) => {
  const { web } = await serve(t);
  const port = Number(new URL(web.url).port);
  await assert.rejects(
    startWeb({ port, state: fresh, dist: tempDir('web-'), token }),
    { message: `cockpit could not start: port ${port} is in use` },
  );
});

test('close ends open streams and frees the port', async (t) => {
  const { web } = await serve(t);
  const port = Number(new URL(web.url).port);
  const stream = events(await fetch(`${web.url}/api/events`, { headers: { cookie } }));
  await stream.next();
  await web.close();
  assert.equal(await stream.next(1000), null);
  const again = await startWeb({ port, state: fresh, dist: tempDir('web-'), token });
  await again.close();
});

// The home network listener, on 127.0.0.2 so it differs from the plain one on 127.0.0.1.
const LAN = '127.0.0.2';
const lanCert = selfSigned({ ip: LAN, now: Date.now() });

/** A server with the plain listener and the HTTPS one on 127.0.0.2. */
async function serveLan(t, lan = {}) {
  const web = await startWeb({ port: 0, state: fresh, dist: tempDir('web-'), token,
    lan: { host: LAN, cert: lanCert.cert, key: lanCert.key, ...lan } });
  t.after(() => web.close());
  return web;
}

/** An HTTPS request that trusts only the cockpit's certificate. */
function secure(url, { method = 'GET', headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = httpsRequest(url, { method, headers, ca: lanCert.cert }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('the home network link is HTTPS on its host and the same port', async (t) => {
  const web = await serveLan(t);
  const port = new URL(web.url).port;
  assert.equal(web.lanUrl, `https://${LAN}:${port}`);
  assert.equal(web.lanLink, `https://${LAN}:${port}/?t=${token}`);
});

test('over HTTPS the link sets a Secure cookie, and the cookie then opens the page', async (t) => {
  const web = await serveLan(t);
  const res = await secure(web.lanLink ?? '');
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, '/');
  assert.deepEqual(res.headers['set-cookie'], [`cockpit=${token}; HttpOnly; SameSite=Strict; Path=/; Secure`]);
  const page = await secure(`${web.lanUrl}/`, { headers: { cookie } });
  assert.equal(page.status, 200);
  assert.match(page.body, /EventSource/);
});

test('a write on the home network listener needs its own https origin', async (t) => {
  const web = await serveLan(t);
  const port = new URL(web.url).port;
  const write = (origin) => secure(`${web.lanUrl}/api/runs/1/stop`, { method: 'POST', headers: { cookie, origin } });
  assert.equal((await write(`https://${LAN}:${port}`)).status, 404); // past the origin check; no such endpoint yet
  assert.equal((await write(`http://127.0.0.1:${port}`)).status, 403);
});

test('a sender that is not allowed is cut off before any answer', async (t) => {
  /** A real TLS request: its status, or the socket error that ended it. */
  const attempt = (/** @type {string} */ url) => secure(url, { headers: { cookie } }).then(
    (res) => ({ status: res.status, error: null }),
    (/** @type {NodeJS.ErrnoException} */ err) => ({ status: null, error: err.code === 'ECONNRESET' ? 'ECONNRESET' : err.message }));
  const allowed = await serveLan(t, { allow: () => true });
  assert.deepEqual(await attempt(`${allowed.lanUrl}/`), { status: 200, error: null });
  const shut = await serveLan(t, { allow: () => false });
  const got = await attempt(`${shut.lanUrl}/`);
  assert.equal(got.status, null);
  assert.ok(got.error === 'ECONNRESET' || got.error === 'socket hang up', String(got.error));
});

test('the allow check gets the sender address', async (t) => {
  /** @type {string[]} */
  const seen = [];
  const web = await serveLan(t, { allow: (/** @type {string} */ ip) => { seen.push(ip); return true; } });
  assert.equal((await secure(`${web.lanUrl}/`, { headers: { cookie } })).status, 200);
  assert.ok(seen.length > 0 && seen.every((ip) => ip === '127.0.0.1' || ip === '::ffff:127.0.0.1'), seen.join());
});

test('with the home network on, the plain listener works as before', async (t) => {
  const web = await serveLan(t);
  assert.match(web.url, /^http:\/\/127\.0\.0\.1:\d+$/);
  const res = await fetch(web.link, { redirect: 'manual' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('set-cookie'), `cockpit=${token}; HttpOnly; SameSite=Strict; Path=/`);
  const page = await fetch(`${web.url}/`, { headers: { cookie } });
  assert.equal(page.status, 200);
  const write = await fetch(`${web.url}/api/runs/1/stop`, { method: 'POST', headers: { cookie, origin: `https://${LAN}:${new URL(web.url).port}` } });
  assert.equal(write.status, 403);
});

test('without lan there is no home network link', async (t) => {
  const { web } = await serve(t);
  assert.equal(web.lanUrl, null);
  assert.equal(web.lanLink, null);
  assert.equal(web.lanError, null);
});

test('close frees both listeners', async (t) => {
  const web = await serveLan(t);
  const port = Number(new URL(web.url).port);
  const stream = events(await fetch(`${web.url}/api/events`, { headers: { cookie } }));
  await stream.next();
  await web.close();
  assert.equal(await stream.next(1000), null);
  const again = await startWeb({ port, state: fresh, dist: tempDir('web-'), token,
    lan: { host: LAN, cert: lanCert.cert, key: lanCert.key } });
  assert.equal(again.lanError, null);
  assert.equal(again.lanUrl, `https://${LAN}:${port}`);
  await again.close();
});

test('a home network port already in use keeps the plain listener and says why', async (t) => {
  const blocker = createServer();
  await new Promise((r) => blocker.listen(0, LAN, () => r(undefined)));
  t.after(() => blocker.close());
  const port = /** @type {import('node:net').AddressInfo} */ (blocker.address()).port;
  const web = await startWeb({ port, state: fresh, dist: tempDir('web-'), token,
    lan: { host: LAN, cert: lanCert.cert, key: lanCert.key } });
  t.after(() => web.close());
  assert.equal(web.lanError, `port ${port} is in use on ${LAN}`);
  assert.equal(web.lanUrl, null);
  assert.equal(web.lanLink, null);
  assert.equal((await fetch(`${web.url}/`, { headers: { cookie } })).status, 200);
});

test('a home network certificate that cannot be used keeps the plain listener and says why', async (t) => {
  const web = await startWeb({ port: 0, state: fresh, dist: tempDir('web-'), token,
    lan: { host: LAN, cert: 'junk', key: 'junk' } });
  t.after(() => web.close());
  assert.equal(typeof web.lanError, 'string');
  assert.notEqual(web.lanError, '');
  assert.equal(web.lanUrl, null);
  assert.equal(web.lanLink, null);
  assert.equal((await fetch(`${web.url}/`, { headers: { cookie } })).status, 200);
});

test('a home network address this machine does not have keeps the plain listener and says why', async (t) => {
  const web = await serveLan(t, { host: '192.0.2.1' }); // TEST-NET-1: on no machine
  assert.match(web.lanError ?? '', /EADDRNOTAVAIL/);
  assert.equal(web.lanUrl, null);
  assert.equal(web.lanLink, null);
  assert.equal((await fetch(`${web.url}/`, { headers: { cookie } })).status, 200);
});
