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
/** The cookie the cockpit at `url` sets: its name holds the port. */
const cookieFor = (url) => `cockpit-${new URL(url).port}=${token}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** @returns {import('../lib/cockpit-types.mjs').CockpitState} */
const fresh = () => ({ repo: 'o/r', phase: 'running', warnings: [], poll: null, nextCheckAt: null, runs: [] });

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
    const req = request({ host: '127.0.0.1', port, path, headers: { cookie: cookieFor(url) } }, (res) => {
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
  assert.match(res.headers.get('set-cookie') ?? '', new RegExp(`^${cookieFor(web.url)};`));
  const page = await fetch(`${web.url}/`, { headers: { cookie: cookieFor(web.url) } });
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
  const res = await fetch(`${web.url}/`, { headers: { cookie: cookieFor(web.url) } });
  assert.equal(await res.text(), '<p>built</p>');
});

test('other built files are served with their type', async (t) => {
  const { web, dist } = await serve(t, { index: '<p>built</p>' });
  mkdirSync(join(dist, 'assets'));
  writeFileSync(join(dist, 'assets', 'app.js'), 'console.log(1)');
  const res = await fetch(`${web.url}/assets/app.js`, { headers: { cookie: cookieFor(web.url) } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /javascript/);
  assert.equal(await res.text(), 'console.log(1)');
});

test('without a build the bare page is served', async (t) => {
  const { web } = await serve(t);
  const res = await fetch(`${web.url}/`, { headers: { cookie: cookieFor(web.url) } });
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /EventSource\('\/api\/events'\)/);
  assert.match(html, /the full page is not built: run <code>npm run build<\/code> in <code>web\/<\/code>/);
});

test('a built file under assets/ is kept for good', async (t) => {
  const { web, dist } = await serve(t, { index: '<p>built</p>' });
  mkdirSync(join(dist, 'assets'));
  writeFileSync(join(dist, 'assets', 'app-1a2b.js'), 'console.log(1)');
  const res = await fetch(`${web.url}/assets/app-1a2b.js`, { headers: { cookie: cookieFor(web.url) } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'public, max-age=31536000, immutable');
});

test('index.html and other built files outside assets/ are checked again on every load', async (t) => {
  const { web, dist } = await serve(t, { index: '<p>built</p>' });
  writeFileSync(join(dist, 'icon.svg'), '<svg/>');
  for (const path of ['/', '/index.html', '/icon.svg']) {
    const res = await fetch(`${web.url}${path}`, { headers: { cookie: cookieFor(web.url) } });
    assert.equal(res.status, 200, path);
    assert.equal(res.headers.get('cache-control'), 'no-cache', path);
  }
});

test('the bare page is checked again on every load', async (t) => {
  const { web } = await serve(t);
  const res = await fetch(`${web.url}/`, { headers: { cookie: cookieFor(web.url) } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-cache');
});

test('icons, fonts and the manifest are served with their type', async (t) => {
  const { web, dist } = await serve(t, { index: '<p>built</p>' });
  const files = {
    'icon.png': 'image/png',
    'favicon.ico': 'image/x-icon',
    'font.woff': 'font/woff',
    'site.webmanifest': 'application/manifest+json',
  };
  for (const [name, type] of Object.entries(files)) {
    writeFileSync(join(dist, name), 'x');
    const res = await fetch(`${web.url}/${name}`, { headers: { cookie: cookieFor(web.url) } });
    assert.equal(res.status, 200, name);
    assert.equal(res.headers.get('content-type'), type, name);
  }
});

test('anything else is 404 JSON', async (t) => {
  const { web } = await serve(t);
  for (const path of ['/nope.js', '/api/nope', '/assets']) {
    const res = await fetch(`${web.url}${path}`, { headers: { cookie: cookieFor(web.url) } });
    assert.equal(res.status, 404, path);
    assert.match(res.headers.get('content-type') ?? '', /application\/json/);
    assert.deepEqual(await res.json(), { error: 'not found' });
  }
});

test('the stream sends the state on connect and one event for a burst of changes', async (t) => {
  const { web, set, state } = await serve(t);
  const res = await fetch(`${web.url}/api/events`, { headers: { cookie: cookieFor(web.url) } });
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
  const stream = events(await fetch(`${web.url}/api/events`, { headers: { cookie: cookieFor(web.url) } }));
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
  const res = await fetch(`${web.url}/api/events`, { headers: { cookie: cookieFor(web.url) }, signal: abort.signal });
  const stream = events(res);
  await stream.next();
  abort.abort();
  await sleep(50);
  web.changed();
  await sleep(400);
  const page = await fetch(`${web.url}/`, { headers: { cookie: cookieFor(web.url) } });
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

test('a port already in use rejects with code EADDRINUSE, so the factory can take a free port instead', async (t) => {
  const { web } = await serve(t);
  const port = Number(new URL(web.url).port);
  await assert.rejects(startWeb({ port, state: fresh, dist: tempDir('web-'), token }), { code: 'EADDRINUSE' });
});

test('close ends open streams and frees the port', async (t) => {
  const { web } = await serve(t);
  const port = Number(new URL(web.url).port);
  const stream = events(await fetch(`${web.url}/api/events`, { headers: { cookie: cookieFor(web.url) } }));
  await stream.next();
  await web.close();
  assert.equal(await stream.next(1000), null);
  const again = await startWeb({ port, state: fresh, dist: tempDir('web-'), token });
  await again.close();
});

test('close sends a change still inside the wait before it ends the streams', async (t) => {
  const { web, set } = await serve(t);
  const stream = events(await fetch(`${web.url}/api/events`, { headers: { cookie: cookieFor(web.url) } }));
  await stream.next();
  set({ ...fresh(), phase: 'stopped' });
  web.changed();
  await web.close();
  assert.equal((await stream.next(1000))?.data.phase, 'stopped');
  assert.equal(await stream.next(1000), null);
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
  assert.deepEqual(res.headers['set-cookie'], [`${cookieFor(web.url)}; HttpOnly; SameSite=Strict; Path=/; Secure`]);
  const page = await secure(`${web.lanUrl}/`, { headers: { cookie: cookieFor(web.url) } });
  assert.equal(page.status, 200);
  assert.match(page.body, /EventSource/);
});

test('a write on the home network listener needs its own https origin', async (t) => {
  const web = await serveLan(t);
  const port = new URL(web.url).port;
  const write = (origin) => secure(`${web.lanUrl}/api/runs/1/stop`, { method: 'POST', headers: { cookie: cookieFor(web.url), origin } });
  assert.equal((await write(`https://${LAN}:${port}`)).status, 404); // past the origin check; no such endpoint yet
  assert.equal((await write(`http://127.0.0.1:${port}`)).status, 403);
});

test('a sender that is not allowed is cut off before any answer', async (t) => {
  /** A real TLS request: its status, or the socket error that ended it. */
  const attempt = (/** @type {string} */ url) => secure(url, { headers: { cookie: cookieFor(url) } }).then(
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
  assert.equal((await secure(`${web.lanUrl}/`, { headers: { cookie: cookieFor(web.url) } })).status, 200);
  assert.ok(seen.length > 0 && seen.every((ip) => ip === '127.0.0.1' || ip === '::ffff:127.0.0.1'), seen.join());
});

test('with the home network on, the plain listener works as before', async (t) => {
  const web = await serveLan(t);
  assert.match(web.url, /^http:\/\/127\.0\.0\.1:\d+$/);
  const res = await fetch(web.link, { redirect: 'manual' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('set-cookie'), `${cookieFor(web.url)}; HttpOnly; SameSite=Strict; Path=/`);
  const page = await fetch(`${web.url}/`, { headers: { cookie: cookieFor(web.url) } });
  assert.equal(page.status, 200);
  const write = await fetch(`${web.url}/api/runs/1/stop`, { method: 'POST', headers: { cookie: cookieFor(web.url), origin: `https://${LAN}:${new URL(web.url).port}` } });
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
  const stream = events(await fetch(`${web.url}/api/events`, { headers: { cookie: cookieFor(web.url) } }));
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
  assert.equal((await fetch(`${web.url}/`, { headers: { cookie: cookieFor(web.url) } })).status, 200);
});

test('a home network certificate that cannot be used keeps the plain listener and says why', async (t) => {
  const web = await startWeb({ port: 0, state: fresh, dist: tempDir('web-'), token,
    lan: { host: LAN, cert: 'junk', key: 'junk' } });
  t.after(() => web.close());
  assert.equal(typeof web.lanError, 'string');
  assert.notEqual(web.lanError, '');
  assert.equal(web.lanUrl, null);
  assert.equal(web.lanLink, null);
  assert.equal((await fetch(`${web.url}/`, { headers: { cookie: cookieFor(web.url) } })).status, 200);
});

test('a home network address this machine does not have keeps the plain listener and says why', async (t) => {
  const web = await serveLan(t, { host: '192.0.2.1' }); // TEST-NET-1: on no machine
  assert.match(web.lanError ?? '', /EADDRNOTAVAIL/);
  assert.equal(web.lanUrl, null);
  assert.equal(web.lanLink, null);
  assert.equal((await fetch(`${web.url}/`, { headers: { cookie: cookieFor(web.url) } })).status, 200);
});

/** A server with `routes`, and what its handlers were called with. */
async function serveRoutes(t, routes) {
  /** @type {string[]} */
  const lines = [];
  const web = await startWeb({ port: 0, state: fresh, dist: tempDir('web-'), token, routes, log: (m) => lines.push(m) });
  t.after(() => web.close());
  return { web, lines };
}

/**
 * A fake route that records its calls and answers `answer`.
 * @param {{ status: number, body: unknown }} [answer]
 */
function recorder(answer = { status: 200, body: { done: true } }) {
  /** @type {any[]} */
  const calls = [];
  return { calls, handler: (req) => { calls.push(req); return answer; } };
}

/** A POST from the page itself: the cookie, its Origin and a JSON content type, unless `headers` says otherwise. */
function post(web, path, body, headers = {}) {
  return fetch(`${web.url}${path}`, {
    method: 'POST', body,
    headers: { cookie: cookieFor(web.url), origin: web.url, 'content-type': 'application/json', ...headers },
  });
}

test('a matching POST from the page reaches its route with the params and the parsed body', async (t) => {
  const stop = recorder();
  const { web } = await serveRoutes(t, { 'POST /api/runs/:issue/stop': stop.handler });
  const res = await post(web, '/api/runs/12/stop?x=1', '{"why":"slow"}');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /application\/json/);
  assert.deepEqual(await res.json(), { done: true });
  assert.equal(stop.calls.length, 1);
  assert.deepEqual(stop.calls[0].params, { issue: 12 });
  assert.deepEqual(stop.calls[0].body, { why: 'slow' });
  assert.equal(stop.calls[0].query.get('x'), '1');
});

test('a route answer of another status is sent as it is', async (t) => {
  const stop = recorder({ status: 409, body: { error: '#12 has no session running' } });
  const { web } = await serveRoutes(t, { 'POST /api/runs/:issue/stop': stop.handler });
  const res = await post(web, '/api/runs/12/stop', '');
  assert.equal(res.status, 409);
  assert.deepEqual(await res.json(), { error: '#12 has no session running' });
  assert.deepEqual(stop.calls[0].body, {});
});

test('a matching GET reaches its route with an empty body', async (t) => {
  const list = recorder({ status: 200, body: [1] });
  const { web } = await serveRoutes(t, { 'GET /api/list': list.handler });
  const res = await fetch(`${web.url}/api/list`, { headers: { cookie: cookieFor(web.url) } });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), [1]);
  assert.deepEqual(list.calls[0].body, {});
});

test('a write without Origin is 403 and never reaches the route', async (t) => {
  const stop = recorder();
  const { web } = await serveRoutes(t, { 'POST /api/runs/:issue/stop': stop.handler });
  const res = await fetch(`${web.url}/api/runs/12/stop`, { method: 'POST', body: '{}', headers: { cookie: cookieFor(web.url), 'content-type': 'application/json' } });
  assert.equal(res.status, 403);
  assert.equal(stop.calls.length, 0);
});

test('a request without the cookie is 401 and never reaches the route', async (t) => {
  const list = recorder();
  const { web } = await serveRoutes(t, { 'GET /api/list': list.handler });
  const res = await fetch(`${web.url}/api/list`);
  assert.equal(res.status, 401);
  assert.equal(list.calls.length, 0);
});

test('a body over 64 KB is 400 and never reaches the route', async (t) => {
  const stop = recorder();
  const { web } = await serveRoutes(t, { 'POST /api/runs/:issue/stop': stop.handler });
  const res = await post(web, '/api/runs/12/stop', JSON.stringify({ a: 'x'.repeat(70 * 1024) }));
  assert.equal(res.status, 400);
  assert.equal(typeof (await res.json()).error, 'string');
  assert.equal(stop.calls.length, 0);
});

test('a body that is not JSON is 400 and never reaches the route', async (t) => {
  const stop = recorder();
  const { web } = await serveRoutes(t, { 'POST /api/runs/:issue/stop': stop.handler });
  const res = await post(web, '/api/runs/12/stop', 'not json');
  assert.equal(res.status, 400);
  assert.equal(typeof (await res.json()).error, 'string');
  assert.equal(stop.calls.length, 0);
});

test('a write that is not application/json is 400 and never reaches the route', async (t) => {
  const stop = recorder();
  const { web } = await serveRoutes(t, { 'POST /api/runs/:issue/stop': stop.handler });
  const res = await post(web, '/api/runs/12/stop', '{}', { 'content-type': 'text/plain' });
  assert.equal(res.status, 400);
  assert.equal(typeof (await res.json()).error, 'string');
  assert.equal(stop.calls.length, 0);
});

test('a route that throws is 500 with a plain message, and the error is logged', async (t) => {
  const { web, lines } = await serveRoutes(t, { 'POST /api/runs/:issue/stop': () => { throw new Error('boom'); } });
  const res = await post(web, '/api/runs/12/stop', '{}');
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: 'the cockpit hit an error; see the terminal' });
  assert.equal(lines.length, 1);
  assert.match(lines[0], /boom/);
});

test('a route that answers no { status, body } is 500 with a plain message, and that is logged', async (t) => {
  for (const bad of [undefined, 'ok', { status: 'ok', body: {} }]) {
    const { web, lines } = await serveRoutes(t, { 'POST /api/runs/:issue/stop': () => bad });
    const res = await post(web, '/api/runs/12/stop', '{}');
    assert.equal(res.status, 500);
    assert.deepEqual(await res.json(), { error: 'the cockpit hit an error; see the terminal' });
    assert.equal(lines.length, 1);
    assert.match(lines[0], /POST \/api\/runs\/12\/stop failed/);
  }
});

test('with routes, an unknown /api/ path is still 404 and the stream still works', async (t) => {
  const { web } = await serveRoutes(t, { 'POST /api/runs/:issue/stop': recorder().handler });
  const res = await fetch(`${web.url}/api/x`, { headers: { cookie: cookieFor(web.url) } });
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: 'not found' });
  const write = await post(web, '/api/x', '{}');
  assert.equal(write.status, 404);
  const stream = events(await fetch(`${web.url}/api/events`, { headers: { cookie: cookieFor(web.url) } }));
  t.after(() => stream.cancel());
  assert.deepEqual(await stream.next(), { event: 'state', data: fresh() });
});

test('a body over 64 KB sent without a length is 400 too', async (t) => {
  const stop = recorder();
  const { web } = await serveRoutes(t, { 'POST /api/runs/:issue/stop': stop.handler });
  const chunk = new TextEncoder().encode('x'.repeat(10 * 1024));
  let sent = 0;
  const body = new ReadableStream({
    pull(c) { if (sent++ < 7) c.enqueue(chunk); else c.close(); },
  });
  const res = await fetch(`${web.url}/api/runs/12/stop`, /** @type {RequestInit} */ ({
    method: 'POST', body, duplex: 'half',
    headers: { cookie: cookieFor(web.url), origin: web.url, 'content-type': 'application/json' },
  }));
  assert.equal(res.status, 400);
  assert.equal(stop.calls.length, 0);
});

test('a GET route answer has an ETag and is checked again on every use', async (t) => {
  const list = recorder({ status: 200, body: [1] });
  const { web } = await serveRoutes(t, { 'GET /api/list': list.handler });
  const res = await fetch(`${web.url}/api/list`, { headers: { cookie: cookieFor(web.url) } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('etag') ?? '', /^"[0-9a-f]+"$/);
  assert.equal(res.headers.get('cache-control'), 'no-cache');
});

test('a GET with the ETag it was given gets 304 and no body', async (t) => {
  const list = recorder({ status: 200, body: [1] });
  const { web } = await serveRoutes(t, { 'GET /api/list': list.handler });
  const first = await fetch(`${web.url}/api/list`, { headers: { cookie: cookieFor(web.url) } });
  const etag = first.headers.get('etag') ?? '';
  const again = await raw304(web.url, '/api/list', etag);
  assert.equal(again.status, 304);
  assert.equal(again.body, '');
  assert.equal(again.etag, etag);
});

test('a GET whose If-None-Match lists the ETag among others gets 304', async (t) => {
  const { web } = await serveRoutes(t, { 'GET /api/list': recorder({ status: 200, body: [1] }).handler });
  const first = await fetch(`${web.url}/api/list`, { headers: { cookie: cookieFor(web.url) } });
  const etag = first.headers.get('etag') ?? '';
  const again = await raw304(web.url, '/api/list', `"x", ${etag}`);
  assert.equal(again.status, 304);
  assert.equal(again.body, '');
});

test('a GET whose If-None-Match holds the weak form of the ETag gets 304', async (t) => {
  const { web } = await serveRoutes(t, { 'GET /api/list': recorder({ status: 200, body: [1] }).handler });
  const first = await fetch(`${web.url}/api/list`, { headers: { cookie: cookieFor(web.url) } });
  const etag = first.headers.get('etag') ?? '';
  const again = await raw304(web.url, '/api/list', `W/${etag}`);
  assert.equal(again.status, 304);
  assert.equal(again.body, '');
});

test('a GET whose If-None-Match is * gets 304', async (t) => {
  const { web } = await serveRoutes(t, { 'GET /api/list': recorder({ status: 200, body: [1] }).handler });
  const again = await raw304(web.url, '/api/list', '*');
  assert.equal(again.status, 304);
  assert.equal(again.body, '');
});

test('a GET whose If-None-Match holds only other ETags gets 200', async (t) => {
  const { web } = await serveRoutes(t, { 'GET /api/list': recorder({ status: 200, body: [1] }).handler });
  const again = await raw304(web.url, '/api/list', '"x", W/"y"');
  assert.equal(again.status, 200);
  assert.deepEqual(JSON.parse(again.body), [1]);
});

test('a GET whose answer changed gets 200 and a new ETag, even with the old one', async (t) => {
  let body = [1];
  const { web } = await serveRoutes(t, { 'GET /api/list': () => ({ status: 200, body }) });
  const first = await fetch(`${web.url}/api/list`, { headers: { cookie: cookieFor(web.url) } });
  const etag = first.headers.get('etag') ?? '';
  body = [1, 2];
  const again = await raw304(web.url, '/api/list', etag);
  assert.equal(again.status, 200);
  assert.deepEqual(JSON.parse(again.body), [1, 2]);
  assert.match(again.etag ?? '', /^"[0-9a-f]+"$/);
  assert.notEqual(again.etag, etag);
});

test('writes and error answers get no ETag', async (t) => {
  const { web } = await serveRoutes(t, {
    'POST /api/runs/:issue/stop': recorder().handler,
    'GET /api/missing': recorder({ status: 404, body: { error: 'no' } }).handler,
  });
  const write = await post(web, '/api/runs/12/stop', '{}');
  assert.equal(write.status, 200);
  assert.equal(write.headers.get('etag'), null);
  const missing = await fetch(`${web.url}/api/missing`, { headers: { cookie: cookieFor(web.url) } });
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('etag'), null);
});

/** A GET with `If-None-Match`, on a raw request so nothing between keeps or fills in the body. */
function raw304(url, path, etag) {
  const { port } = new URL(url);
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, headers: { cookie: cookieFor(url), 'if-none-match': etag } }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, etag: res.headers.etag, body }));
    });
    req.on('error', reject);
    req.end();
  });
}
