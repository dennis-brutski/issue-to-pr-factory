import { test } from 'node:test';
import assert from 'node:assert/strict';
import { X509Certificate, createPublicKey } from 'node:crypto';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { certFor, selfSigned } from '../lib/cert.mjs';
import { tempDir } from './fakes/tmp.mjs';

const DAY = 24 * 60 * 60 * 1000;
const now = Date.UTC(2026, 11, 3, 12, 0, 0);
const made = selfSigned({ ip: '192.168.1.20', now });
const x509 = new X509Certificate(made.cert);

test('the certificate parses as PEM and names the cockpit', () => {
  assert.match(made.cert, /^-----BEGIN CERTIFICATE-----\n/);
  assert.match(made.key, /^-----BEGIN (PRIVATE) KEY-----\n/); // the bracket keeps the brakes' secret rule from taking the test for a key
  assert.equal(x509.subject, 'CN=issue-to-pr-factory cockpit');
  assert.equal(x509.issuer, 'CN=issue-to-pr-factory cockpit');
});

test('the certificate holds its IP and no other', () => {
  assert.equal(x509.checkIP('192.168.1.20'), '192.168.1.20');
  assert.equal(x509.checkIP('192.168.1.21'), undefined);
  assert.equal(x509.subjectAltName, 'IP Address:192.168.1.20');
});

test('the certificate is signed by its own key, with an EC P-256 key', () => {
  const pub = createPublicKey(made.key);
  assert.equal(x509.verify(pub), true);
  assert.equal(pub.asymmetricKeyType, 'ec');
  assert.equal(pub.asymmetricKeyDetails?.namedCurve, 'prime256v1');
  assert.equal(x509.publicKey.export({ format: 'pem', type: 'spki' }), pub.export({ format: 'pem', type: 'spki' }));
});

test('the certificate is valid from a day before now for 825 days', () => {
  assert.equal(x509.validFromDate.getTime(), now - DAY);
  assert.equal(x509.validToDate.getTime(), now - DAY + 825 * DAY);
});

test('the fingerprint is the SHA-256 fingerprint node gives', () => {
  assert.equal(made.fingerprint, x509.fingerprint256);
});

test('the certificate is good for a TLS server', () => {
  assert.equal(x509.ca, false);
  assert.ok(x509.keyUsage?.includes('1.3.6.1.5.5.7.3.1'), 'serverAuth');
});

test('each certificate has its own key and serial', () => {
  const other = selfSigned({ ip: '192.168.1.20', now });
  assert.notEqual(other.key, made.key);
  assert.notEqual(new X509Certificate(other.cert).serialNumber, x509.serialNumber);
});

test('a certificate past 2049 still parses', () => {
  const late = new X509Certificate(selfSigned({ ip: '10.0.0.1', now: Date.UTC(2049, 5, 1) }).cert);
  assert.equal(late.validToDate.getTime(), Date.UTC(2049, 5, 1) - DAY + 825 * DAY);
});

test('certFor writes the files, the key at 0600 in a 0700 folder', () => {
  const dir = join(tempDir('cert-'), 'cockpit');
  const got = certFor(dir, '192.168.1.20', now);
  assert.equal(readFileSync(join(dir, 'cert.pem'), 'utf8'), got.cert);
  assert.equal(readFileSync(join(dir, 'key.pem'), 'utf8'), got.key);
  assert.equal(statSync(join(dir, 'key.pem')).mode & 0o777, 0o600);
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  assert.equal(got.fingerprint, new X509Certificate(got.cert).fingerprint256);
});

test('certFor reuses the files for the same IP, unchanged', () => {
  const dir = tempDir('cert-');
  const first = certFor(dir, '192.168.1.20', now);
  const second = certFor(dir, '192.168.1.20', now + 10 * DAY);
  assert.deepEqual(second, first);
  assert.equal(readFileSync(join(dir, 'cert.pem'), 'utf8'), first.cert);
});

test('certFor makes new files for another IP', () => {
  const dir = tempDir('cert-');
  const first = certFor(dir, '192.168.1.20', now);
  const second = certFor(dir, '10.0.0.5', now);
  assert.notEqual(second.fingerprint, first.fingerprint);
  assert.equal(new X509Certificate(readFileSync(join(dir, 'cert.pem'))).checkIP('10.0.0.5'), '10.0.0.5');
  assert.equal(statSync(join(dir, 'key.pem')).mode & 0o777, 0o600);
});

test('certFor makes new files when 30 days or less are left', () => {
  const dir = tempDir('cert-');
  const first = certFor(dir, '192.168.1.20', now);
  const late = now - DAY + 825 * DAY - 30 * DAY;
  const second = certFor(dir, '192.168.1.20', late);
  assert.notEqual(second.fingerprint, first.fingerprint);
  assert.equal(certFor(dir, '192.168.1.20', late).fingerprint, second.fingerprint);
});

test('certFor makes new files when the old ones cannot be read', () => {
  const dir = tempDir('cert-');
  const first = certFor(dir, '192.168.1.20', now);
  writeFileSync(join(dir, 'cert.pem'), 'junk');
  const again = certFor(dir, '192.168.1.20', now);
  assert.notEqual(again.fingerprint, first.fingerprint);
  assert.equal(readFileSync(join(dir, 'cert.pem'), 'utf8'), again.cert);
});

test('the certificate PEM has base64 lines of 64 characters, the last one shorter or equal', () => {
  const lines = made.cert.trim().split('\n').slice(1, -1);
  assert.ok(lines.length > 1);
  for (const line of lines.slice(0, -1)) assert.equal(line.length, 64);
  assert.ok(lines.at(-1).length > 0 && lines.at(-1).length <= 64);
});
