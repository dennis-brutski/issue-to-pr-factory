import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COOKIE, gate, newToken } from '../lib/web-auth.mjs';

const token = 'a'.repeat(64);
const self = 'http://127.0.0.1:4100';
const keys = { token, self };
const get = (url, o = {}) => gate({ method: 'GET', url, ...o }, keys);
const post = (o = {}) => gate({ method: 'POST', url: '/api/runs/1/stop', ...o }, keys);
const errorOf = (v) => ('error' in v ? v.error : null);

test('a new token is 64 hex characters and differs each time', () => {
  const a = newToken();
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, newToken());
});

test('the cookie is called cockpit', () => assert.equal(COOKIE, 'cockpit'));

test('the right token in the link sets the cookie and drops it from the address', () => {
  assert.deepEqual(get(`/?t=${token}`), {
    status: 302, location: '/', setCookie: `cockpit=${token}; HttpOnly; SameSite=Strict; Path=/`,
  });
});

test('only t is dropped from the query', () => {
  const v = get(`/history?t=${token}&x=1`);
  assert.equal('location' in v && v.location, '/history?x=1');
});

test('a wrong token in the link is refused', () =>
  assert.equal(get('/?t=wrong').status, 401));

test('no cookie is refused and says to open the link', () => {
  const v = get('/api/events');
  assert.equal(v.status, 401);
  assert.match(errorOf(v), /open the link the terminal printed/);
});

test('the right cookie lets a read in, alone or among others', () => {
  assert.deepEqual(get('/api/events', { cookie: `cockpit=${token}` }), { status: 200 });
  assert.deepEqual(get('/api/events', { cookie: `a=1; cockpit=${token}; b=2` }), { status: 200 });
});

test('a strange cookie is refused and never throws', () => {
  for (const cookie of ['cockpit=wrong', 'cockpit', 'cockpit=', `xcockpit=${token}`, `cockpit=${token.slice(1)}`]) {
    assert.equal(get('/api/events', { cookie }).status, 401, cookie);
  }
});

test('a write with the right cookie from the page itself is let in', () =>
  assert.deepEqual(post({ cookie: `cockpit=${token}`, origin: self }), { status: 200 }));

test('a write from no origin or another origin is forbidden', () => {
  for (const origin of [undefined, 'http://localhost:4100', 'http://evil.example']) {
    const v = post({ cookie: `cockpit=${token}`, origin });
    assert.equal(v.status, 403, String(origin));
    assert.equal(typeof errorOf(v), 'string');
  }
  assert.equal(gate({ method: 'PATCH', url: '/x', cookie: `cockpit=${token}` }, keys).status, 403);
  assert.equal(gate({ method: 'DELETE', url: '/x', cookie: `cockpit=${token}` }, keys).status, 403);
});

test('a write with no cookie is refused before its origin is looked at', () =>
  assert.equal(post({ origin: 'http://evil.example' }).status, 401));

test('a malformed request target is refused and never throws', () => {
  let v;
  assert.doesNotThrow(() => {
    v = gate({ method: 'GET', url: 'http://[' }, keys);
  });
  assert.equal(v?.status, 401);
  assert.equal(typeof errorOf(v), 'string');
});
