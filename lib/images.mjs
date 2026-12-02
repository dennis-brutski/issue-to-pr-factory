// Images embedded in an issue (GitHub attachment links), saved where the agent can Read them.
// The text comes from outside and the download runs in the factory, which has network:
// only https://github.com/user-attachments/assets/ links, no login sent, redirects only to GitHub's hosts,
// a size cap while streaming, a timeout, the type from the first bytes, and file names of our own.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** At most this many images are saved per item; later links get a note. */
export const MAX_IMAGES = 3;
/** The largest image saved, in bytes. */
export const MAX_BYTES = 5 * 1024 * 1024;
/** How long one download may take, redirects included. */
export const TIMEOUT_MS = 20_000;
const MAX_REDIRECTS = 5;

// Hosts a download may be redirected to: GitHub's own file hosts.
const FILE_HOSTS = new Set(['github.com', 'github-production-user-asset-6210df.s3.amazonaws.com']);
const isGitHubHost = (u) => u.protocol === 'https:' && !u.username && !u.password && !u.port
  && (FILE_HOSTS.has(u.hostname) || u.hostname.endsWith('.githubusercontent.com'));

const PREFIX = '/user-attachments/assets/';

/**
 * Checks one link: https, host exactly github.com, no login or port, path under /user-attachments/assets/.
 * @param {string} link
 * @returns {string | null} the parsed link, or null when it is not a GitHub attachment
 */
export function attachmentUrl(link) {
  let u;
  try { u = new URL(link); } catch { return null; }
  const ok = u.protocol === 'https:' && u.hostname === 'github.com' && !u.port && !u.username && !u.password
    && u.pathname.startsWith(PREFIX) && u.pathname.length > PREFIX.length;
  return ok ? u.href : null;
}

// Lower-cases ASCII letters only, so every index still matches the original text.
const asciiLower = (s) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
const SPACE = new Set([' ', '\t', '\n', '\r', '\f']);

// The value of src= in one <img ...> tag, as [start, end] in the tag, or null.
function srcIn(tag) {
  const low = asciiLower(tag);
  for (let i = low.indexOf('src'); i !== -1; i = low.indexOf('src', i + 1)) {
    if (!SPACE.has(low[i - 1])) continue; // not data-src
    let j = i + 3;
    while (SPACE.has(low[j])) j++;
    if (low[j] !== '=') continue;
    j++;
    while (SPACE.has(low[j])) j++;
    const quote = tag[j] === '"' || tag[j] === "'" ? tag[j] : null;
    const start = quote ? j + 1 : j;
    let end = start;
    while (end < tag.length && (quote ? tag[end] !== quote : !SPACE.has(tag[end]) && tag[end] !== '>')) end++;
    return [start, end];
  }
  return null;
}

// Every image link in one text, as { start, end, url }: the src of an <img> tag and the target of ![alt](target).
// Only links that pass attachmentUrl.
function spans(text) {
  const found = [];
  const add = (start, end) => {
    const url = attachmentUrl(text.slice(start, end));
    if (url) found.push({ start, end, url });
  };
  const low = asciiLower(text);
  for (let i = low.indexOf('<img'); i !== -1; i = low.indexOf('<img', i + 1)) {
    if (!SPACE.has(low[i + 4])) continue;
    const close = text.indexOf('>', i);
    const tag = text.slice(i, close === -1 ? text.length : close + 1);
    const src = srcIn(tag);
    if (src) add(i + src[0], i + src[1]);
  }
  for (let i = text.indexOf('!['); i !== -1; i = text.indexOf('![', i + 1)) {
    const mid = text.indexOf('](', i);
    const line = text.indexOf('\n', i);
    if (mid === -1 || (line !== -1 && line < mid)) continue;
    const start = mid + 2;
    let end = start;
    while (end < text.length && text[end] !== ')' && !SPACE.has(text[end])) end++;
    add(start, end);
  }
  return found.sort((a, b) => a.start - b.start);
}

/**
 * Finds the GitHub attachment links in <img src="..."> tags and ![alt](...) images.
 * @param {(string | null | undefined)[]} texts the issue body and the comments to read
 * @returns {string[]} each link once, in the order they appear
 */
export function imageLinks(texts) {
  const links = texts.flatMap((t) => (t ? spans(t).map((s) => s.url) : []));
  return [...new Set(links)];
}

/**
 * The image type from a file's first bytes. SVG is no image here.
 * @param {Uint8Array} bytes
 * @returns {'png' | 'jpg' | 'gif' | 'webp' | null} null when it is none of these
 */
export function imageType(bytes) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const starts = (sig, at = 0) => b.length >= at + sig.length && sig.every((x, i) => b[at + i] === x);
  const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (starts([0xff, 0xd8, 0xff])) return 'jpg';
  if (starts(ascii('GIF87a')) || starts(ascii('GIF89a'))) return 'gif';
  if (starts(ascii('RIFF')) && starts(ascii('WEBP'), 8)) return 'webp';
  return null;
}

const size = (n) => (n >= 1024 * 1024 ? `${n / 1024 / 1024} MB` : `${n} bytes`);

/**
 * Downloads one attachment with a plain request: no token, no login. Every redirect is checked
 * against GitHub's own hosts; the size cap is enforced while reading.
 * @param {string} link a GitHub attachment link
 * @param {{ fetch?: typeof globalThis.fetch, maxBytes?: number, timeoutMs?: number }} [opts]
 * @returns {Promise<Buffer>} the file's bytes
 * Throws with a short reason: not an attachment, a refused redirect, an HTTP error, too large, timed out.
 */
export async function downloadImage(link, { fetch = globalThis.fetch, maxBytes = MAX_BYTES, timeoutMs = TIMEOUT_MS } = {}) {
  if (!attachmentUrl(link)) throw new Error('not a GitHub attachment link');
  const signal = AbortSignal.timeout(timeoutMs);
  const tooLarge = () => new Error(`larger than ${size(maxBytes)}`);
  try {
    let url = link;
    for (let hops = 0; ; hops++) {
      const res = await fetch(url, { redirect: 'manual', credentials: 'omit', signal });
      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel();
        if (hops >= MAX_REDIRECTS) throw new Error('too many redirects');
        let to;
        try { to = new URL(res.headers.get('location') ?? '', url); } catch { throw new Error('a redirect without a valid target'); }
        if (!isGitHubHost(to)) throw new Error(`redirect to ${to.hostname} refused`);
        url = to.href;
        continue;
      }
      if (!res.ok) { await res.body?.cancel(); throw new Error(`HTTP ${res.status}`); }
      if (Number(res.headers.get('content-length')) > maxBytes) { await res.body?.cancel(); throw tooLarge(); }
      const chunks = [];
      let total = 0;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) { await reader.cancel(); throw tooLarge(); }
        chunks.push(value);
      }
      return Buffer.concat(chunks);
    }
  } catch (e) {
    if (signal.aborted) throw new Error(`timed out after ${timeoutMs / 1000} s`);
    throw e;
  }
}

/**
 * Downloads the images linked in the texts into `dir` as image-1.png, image-2.jpg, ...
 * Clears `dir` first; makes nothing when there are no links. Never throws: a link that fails,
 * is not an image, is too large or comes after the first MAX_IMAGES gets a note instead of a file.
 * @param {(string | null | undefined)[]} texts trusted text only: the body as the prompt gets it and the owner's comments
 * @param {string} dir the folder for the files
 * @param {(link: string) => Promise<Uint8Array>} download
 * @returns {Promise<Map<string, { file?: string, note?: string }>>} per link: the saved file, or why there is none
 */
export async function saveImages(texts, dir, download) {
  const links = imageLinks(texts);
  const saved = new Map();
  if (!links.length) return saved;
  try {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
  } catch (e) {
    for (const link of links) saved.set(link, { note: `could not make the image folder: ${e.message}` });
    return saved;
  }
  await Promise.all(links.map(async (link, i) => {
    if (i >= MAX_IMAGES) { saved.set(link, { note: `more than ${MAX_IMAGES} images in this issue` }); return; }
    try {
      const bytes = await download(link);
      if (bytes.length > MAX_BYTES) throw new Error(`larger than ${size(MAX_BYTES)}`);
      const type = imageType(bytes);
      if (!type) throw new Error('not a PNG, JPEG, GIF or WebP image');
      const file = join(dir, `image-${i + 1}.${type}`);
      writeFileSync(file, bytes);
      saved.set(link, { file });
    } catch (e) {
      saved.set(link, { note: e.message });
    }
  }));
  return saved;
}

/**
 * Puts the saved file in place of each image link it was saved from; a link without a file stays, with its note.
 * @param {string} text
 * @param {Map<string, { file?: string, note?: string }>} saved what saveImages returned
 * @returns {string}
 */
export function withImages(text, saved) {
  if (!text || !saved.size) return text;
  let out = '', at = 0;
  for (const s of spans(text)) {
    const r = saved.get(s.url);
    if (!r) continue;
    out += text.slice(at, s.start) + (r.file ?? `${text.slice(s.start, s.end)} (image not loaded: ${r.note})`);
    at = s.end;
  }
  return out + text.slice(at);
}
