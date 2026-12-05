import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cookieName, gate, isPrivateAddress, lanAddress, newToken } from '../lib/web-auth.mjs';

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

test('the cookie is called cockpit with the port of the listener', () => {
  assert.equal(cookieName('http://127.0.0.1:4711'), 'cockpit-4711');
  assert.equal(cookieName('https://192.168.1.20:4712'), 'cockpit-4712');
  assert.equal(cookieName('http://127.0.0.1:80'), 'cockpit-80');
  assert.equal(cookieName('https://192.168.1.20:443'), 'cockpit-443');
});

test('a cookie set by the factory on 4711 does not let a request into the factory on 4712', () => {
  const first = gate({ method: 'GET', url: `/?t=${token}` }, { token, self: 'http://127.0.0.1:4711' });
  const setCookie = 'setCookie' in first ? first.setCookie : '';
  assert.match(setCookie, /^[^=;]*4711[^=;]*=/);
  const cookie = setCookie.split(';')[0];
  assert.equal(gate({ method: 'GET', url: '/api/events', cookie }, { token, self: 'http://127.0.0.1:4712' }).status, 401);
});

test('a Cookie header holding both factories\' cookies passes the gate of each', () => {
  const other = 'b'.repeat(64);
  const cookie = `cockpit-4711=${token}; cockpit-4712=${other}`;
  assert.deepEqual(gate({ method: 'GET', url: '/api/events', cookie }, { token, self: 'http://127.0.0.1:4711' }), { status: 200 });
  assert.deepEqual(gate({ method: 'GET', url: '/api/events', cookie }, { token: other, self: 'http://127.0.0.1:4712' }), { status: 200 });
});

test('the right token in the link sets the cookie and drops it from the address', () => {
  assert.deepEqual(get(`/?t=${token}`), {
    status: 302, location: '/', setCookie: `cockpit-4100=${token}; HttpOnly; SameSite=Strict; Path=/`,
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
  assert.deepEqual(get('/api/events', { cookie: `cockpit-4100=${token}` }), { status: 200 });
  assert.deepEqual(get('/api/events', { cookie: `a=1; cockpit-4100=${token}; b=2` }), { status: 200 });
});

test('a strange cookie is refused and never throws', () => {
  for (const cookie of ['cockpit-4100=wrong', 'cockpit-4100', 'cockpit-4100=', `xcockpit-4100=${token}`, `cockpit-4100=${token.slice(1)}`, `cockpit=${token}`]) {
    assert.equal(get('/api/events', { cookie }).status, 401, cookie);
  }
});

test('a write with the right cookie from the page itself is let in', () =>
  assert.deepEqual(post({ cookie: `cockpit-4100=${token}`, origin: self }), { status: 200 }));

test('a write from no origin or another origin is forbidden', () => {
  for (const origin of [undefined, 'http://localhost:4100', 'http://evil.example']) {
    const v = post({ cookie: `cockpit-4100=${token}`, origin });
    assert.equal(v.status, 403, String(origin));
    assert.equal(typeof errorOf(v), 'string');
  }
  assert.equal(gate({ method: 'PATCH', url: '/x', cookie: `cockpit-4100=${token}` }, keys).status, 403);
  assert.equal(gate({ method: 'DELETE', url: '/x', cookie: `cockpit-4100=${token}` }, keys).status, 403);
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

test('private and loopback addresses are private, also written IPv4-mapped', () => {
  for (const ip of ['127.0.0.1', '127.255.0.9', '10.0.0.1', '10.255.255.255', '172.16.0.1', '172.31.255.254',
    '192.168.1.5', '169.254.10.20', '::1', 'fe80::1', 'febf::abcd', '::ffff:192.168.1.5', '::ffff:127.0.0.1', '::ffff:10.1.2.3']) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
});

test('public, unspecified and malformed addresses are not private', () => {
  for (const ip of ['0.0.0.0', '172.32.0.1', '172.15.255.255', '8.8.8.8', '::ffff:8.8.8.8', '192.169.0.1', '::', '2001:db8::1',
    'fec0::1', '', 'junk', '192.168.1', '192.168.1.256', '192.168.01.1', 'localhost', '::ffff:junk']) {
    assert.equal(isPrivateAddress(ip), false, ip);
  }
});

const nic = (address, { family = 'IPv4', internal = false } = {}) =>
  ({ address, netmask: '255.255.255.0', family, mac: '00:00:00:00:00:00', internal, cidr: `${address}/24` });

test('lan finds the one private address of the machine', () => {
  const interfaces = { lo: [nic('127.0.0.1', { internal: true })], wlan0: [nic('192.168.1.20'), nic('fe80::1', { family: 'IPv6' })] };
  assert.equal(lanAddress(interfaces, 'lan'), '192.168.1.20');
});

test('lan with two candidates is null: the owner must name one', () => {
  const interfaces = { eth0: [nic('192.168.1.20')], wlan0: [nic('10.0.0.5')] };
  assert.equal(lanAddress(interfaces, 'lan'), null);
});

test('lan with only internal or public addresses is null', () => {
  const interfaces = { lo: [nic('127.0.0.1', { internal: true })], eth0: [nic('8.8.8.8')], tun0: [nic('fe80::1', { family: 'IPv6' })], none: undefined };
  assert.equal(lanAddress(interfaces, 'lan'), null);
});

test('an explicit address is used when an interface has it, and is null when none has', () => {
  const interfaces = { eth0: [nic('192.168.1.20')], wlan0: [nic('10.0.0.5')] };
  assert.equal(lanAddress(interfaces, '10.0.0.5'), '10.0.0.5');
  assert.equal(lanAddress(interfaces, '192.168.1.21'), null);
});

test('secure adds Secure to the cookie; without it the cookie is as before', () => {
  const secure = gate({ method: 'GET', url: `/?t=${token}` }, { token, self: 'https://192.168.1.20:4100', secure: true });
  assert.equal('setCookie' in secure && secure.setCookie, `cockpit-4100=${token}; HttpOnly; SameSite=Strict; Path=/; Secure`);
  const plain = gate({ method: 'GET', url: `/?t=${token}` }, { token, self, secure: false });
  assert.equal('setCookie' in plain && plain.setCookie, `cockpit-4100=${token}; HttpOnly; SameSite=Strict; Path=/`);
});
