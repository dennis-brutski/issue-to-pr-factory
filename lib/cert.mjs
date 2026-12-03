// The cockpit's self-signed certificate for the home network (ADR 0011), made with node:crypto only.
// node:crypto signs but cannot build a certificate, so the DER is put together here.
import { X509Certificate, createPrivateKey, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lanAddress } from './web-auth.mjs';

const DAY = 24 * 60 * 60 * 1000;
const NAME = 'issue-to-pr-factory cockpit';
const VALID_DAYS = 825; // the longest an iPhone accepts
const RENEW_DAYS = 30;

const OID = {
  commonName: '2.5.4.3',
  ecdsaWithSha256: '1.2.840.10045.4.3.2',
  subjectAltName: '2.5.29.17',
  basicConstraints: '2.5.29.19',
  extKeyUsage: '2.5.29.37',
  serverAuth: '1.3.6.1.5.5.7.3.1',
};

/**
 * A new EC P-256 key and a self-signed X.509 v3 certificate for one IP address.
 * Valid from a day before `now` for 825 days; signed with ECDSA SHA-256.
 * @param {{ ip: string, now: number }} opts `ip` an IPv4 address; `now` in ms since 1970
 * @returns {{ cert: string, key: string, fingerprint: string }} PEM texts, and the SHA-256 fingerprint
 *   as `X509Certificate.fingerprint256` gives it
 */
export function selfSigned({ ip, now }) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const from = now - DAY;
  const algorithm = seq(oid(OID.ecdsaWithSha256));
  const name = seq(set(seq(oid(OID.commonName), tlv(0x0c, Buffer.from(NAME, 'utf8')))));
  const extensions = seq(
    extension(OID.basicConstraints, seq(), true),
    extension(OID.extKeyUsage, seq(oid(OID.serverAuth))),
    extension(OID.subjectAltName, seq(tlv(0x87, Buffer.from(ip.split('.').map(Number))))),
  );
  const tbs = seq(
    tlv(0xa0, int(Buffer.from([2]))), // v3
    int(randomBytes(16)),
    algorithm,
    name,
    seq(time(from), time(from + VALID_DAYS * DAY)),
    name,
    publicKey.export({ format: 'der', type: 'spki' }),
    tlv(0xa3, extensions),
  );
  const signature = sign('sha256', tbs, privateKey);
  const der = seq(tbs, algorithm, tlv(0x03, Buffer.concat([Buffer.from([0]), signature])));
  const cert = pem('CERTIFICATE', der);
  return {
    cert,
    key: /** @type {string} */ (privateKey.export({ format: 'pem', type: 'pkcs8' })),
    fingerprint: new X509Certificate(cert).fingerprint256,
  };
}

/**
 * The certificate for `ip`, kept in `dir` as cert.pem and key.pem. Reuses them while they hold `ip` and have
 * more than 30 days left; otherwise makes new ones and writes them (the folder at 0700, key.pem at 0600).
 * @param {string} dir the cockpit's folder, `~/.config/issue-to-pr-factory/cockpit/`
 * @param {string} ip
 * @param {number} now ms since 1970
 * @returns {{ cert: string, key: string, fingerprint: string }} as `selfSigned` gives it
 */
export function certFor(dir, ip, now) {
  const certFile = join(dir, 'cert.pem');
  const keyFile = join(dir, 'key.pem');
  try {
    const cert = readFileSync(certFile, 'utf8');
    const key = readFileSync(keyFile, 'utf8');
    const x509 = new X509Certificate(cert);
    if (x509.checkIP(ip) === ip && x509.validToDate.getTime() - now > RENEW_DAYS * DAY
      && x509.checkPrivateKey(createPrivateKey(key))) {
      return { cert, key, fingerprint: x509.fingerprint256 };
    }
  } catch {
    // missing or broken: make new ones
  }
  const made = selfSigned({ ip, now });
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
  writeFileSync(keyFile, made.key, { mode: 0o600 });
  chmodSync(keyFile, 0o600);
  writeFileSync(certFile, made.cert);
  return made;
}

/**
 * The cockpit's address and certificate in the home network, for `startWeb`'s `lan`; or why there are none,
 * and the page then stays on 127.0.0.1.
 * @param {string} webHost `'lan'` or an IPv4 address, as the setting holds it
 * @param {{ interfaces: Parameters<typeof lanAddress>[0], dir: string, now: number }} opts
 *   `interfaces` as `os.networkInterfaces()` gives them; `dir` and `now` as `certFor` takes them
 * @returns {{ lan: { host: string, cert: string, key: string }, fingerprint: string, error: null }
 *   | { lan: null, fingerprint: null, error: string }}
 */
export function homeNetwork(webHost, { interfaces, dir, now }) {
  const host = lanAddress(interfaces, webHost);
  if (host === null) {
    const error = webHost === 'lan'
      ? 'no single private address on this machine; set webHost to one of its addresses'
      : `no network interface has ${webHost}`;
    return { lan: null, fingerprint: null, error };
  }
  try {
    const { cert, key, fingerprint } = certFor(dir, host, now);
    return { lan: { host, cert, key }, fingerprint, error: null };
  } catch (e) {
    return { lan: null, fingerprint: null, error: /** @type {Error} */ (e).message };
  }
}

// A small DER encoder: only what the certificate above needs.

/** @param {number} tag @param {...Buffer} parts */
function tlv(tag, ...parts) {
  const body = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([tag]), length(body.length), body]);
}

/** @param {number} n */
function length(n) {
  if (n < 0x80) return Buffer.from([n]);
  const bytes = [];
  for (let left = n; left > 0; left >>= 8) bytes.unshift(left & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

/** @param {...Buffer} parts */
const seq = (...parts) => tlv(0x30, ...parts);
/** @param {...Buffer} parts */
const set = (...parts) => tlv(0x31, ...parts);

/** A positive INTEGER from big-endian bytes. @param {Buffer} bytes */
function int(bytes) {
  let start = 0;
  while (start < bytes.length - 1 && bytes[start] === 0) start++;
  const trimmed = bytes.subarray(start);
  return tlv(0x02, trimmed[0] & 0x80 ? Buffer.concat([Buffer.from([0]), trimmed]) : trimmed);
}

/** @param {string} dotted */
function oid(dotted) {
  const [a, b, ...rest] = dotted.split('.').map(Number);
  const bytes = [40 * a + b];
  for (const n of rest) {
    const group = [n & 0x7f];
    for (let left = n >> 7; left > 0; left >>= 7) group.unshift(0x80 | (left & 0x7f));
    bytes.push(...group);
  }
  return tlv(0x06, Buffer.from(bytes));
}

/** UTCTime before 2050, GeneralizedTime from then on, to the second. @param {number} ms */
function time(ms) {
  const iso = new Date(ms).toISOString(); // 2026-12-02T12:00:00.000Z
  const digits = `${iso.slice(0, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}Z`;
  const year = Number(iso.slice(0, 4));
  return year < 2050 ? tlv(0x17, Buffer.from(digits.slice(2))) : tlv(0x18, Buffer.from(digits));
}

/** @param {string} id @param {Buffer} value @param {boolean} [critical] */
function extension(id, value, critical = false) {
  return seq(oid(id), ...(critical ? [tlv(0x01, Buffer.from([0xff]))] : []), tlv(0x04, value));
}

/** @param {string} label @param {Buffer} der */
function pem(label, der) {
  const body = der.toString('base64').replace(/.{64}(?=.)/g, '$&\n');
  return `-----BEGIN ${label}-----\n${body}\n-----END ${label}-----\n`;
}
