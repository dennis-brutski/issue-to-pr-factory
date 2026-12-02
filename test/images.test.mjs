import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { imageLinks, attachmentUrl, imageType, saveImages, withImages, downloadImage, MAX_IMAGES, MAX_BYTES } from '../lib/images.mjs';
import { tempDir } from './fakes/tmp.mjs';

const A = 'https://github.com/user-attachments/assets/1111-aaaa';
const B = 'https://github.com/user-attachments/assets/2222-bbbb';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]);
const GIF = Buffer.from('GIF89a....');
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 2, 3, 4]), Buffer.from('WEBPVP8 ')]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');

describe('finding image links', () => {
  test('an <img> tag', () => {
    assert.deepEqual(imageLinks([`Look: <img width="300" alt="Screenshot 2026" src="${A}" />`]), [A]);
  });
  test('an <img> tag with single quotes', () => {
    assert.deepEqual(imageLinks([`<img src='${A}'>`]), [A]);
  });
  test('a markdown image', () => {
    assert.deepEqual(imageLinks([`Broken:\n\n![Screenshot](${A})\n`]), [A]);
  });
  test('a markdown image with a title', () => {
    assert.deepEqual(imageLinks([`![x](${A} "the title")`]), [A]);
  });
  test('a link of another host is ignored', () => {
    assert.deepEqual(imageLinks(['![x](https://example.com/user-attachments/assets/x)', '<img src="https://imgur.com/a.png">']), []);
  });
  test('the same link twice is found once', () => {
    assert.deepEqual(imageLinks([`![a](${A})`, `<img src="${A}">`, `![b](${B})`]), [A, B]);
  });
  test('all links, in order, across every text', () => {
    const texts = [`![1](${A}1) ![2](${A}2)`, `![3](${A}3) <img src="${A}4">`];
    assert.deepEqual(imageLinks(texts), [`${A}1`, `${A}2`, `${A}3`, `${A}4`]);
  });
  test('a plain link outside an image is not an image', () => {
    assert.deepEqual(imageLinks([`see ${A} and [the file](${A})`]), []);
  });
  test('no text, or empty text, finds nothing', () => {
    assert.deepEqual(imageLinks([undefined, null, '']), []);
  });
});

describe('which links count as attachments', () => {
  test('an attachment link on github.com', () => assert.equal(attachmentUrl(A), A));
  test('a look-alike host is ignored', () => {
    assert.equal(attachmentUrl('https://github.com.evil.example/user-attachments/assets/x'), null);
    assert.equal(attachmentUrl('https://evil.example/https://github.com/user-attachments/assets/x'), null);
    assert.equal(attachmentUrl('https://api.github.com/user-attachments/assets/x'), null);
  });
  test('a plain http link is ignored', () => {
    assert.equal(attachmentUrl('http://github.com/user-attachments/assets/x'), null);
  });
  test('a login in the link, another port or another path is ignored', () => {
    assert.equal(attachmentUrl('https://user:pw@github.com/user-attachments/assets/x'), null);
    assert.equal(attachmentUrl('https://github.com:8443/user-attachments/assets/x'), null);
    assert.equal(attachmentUrl('https://github.com/owner/repo/assets/x'), null);
    assert.equal(attachmentUrl('https://github.com/user-attachments/assets/'), null);
  });
  test('text that is no link is ignored', () => {
    assert.equal(attachmentUrl('not a url'), null);
  });
  test('the safety rules hold in the finder too', () => {
    assert.deepEqual(imageLinks(['![x](https://github.com.evil.example/user-attachments/assets/x)', '<img src="http://github.com/user-attachments/assets/x">']), []);
  });
});

describe('the type from the first bytes', () => {
  test('PNG, JPEG, GIF and WebP', () => {
    assert.equal(imageType(PNG), 'png');
    assert.equal(imageType(JPEG), 'jpg');
    assert.equal(imageType(GIF), 'gif');
    assert.equal(imageType(Buffer.from('GIF87a..')), 'gif');
    assert.equal(imageType(WEBP), 'webp');
  });
  test('SVG, text and nothing are no image', () => {
    assert.equal(imageType(SVG), null);
    assert.equal(imageType(Buffer.from('<html>')), null);
    assert.equal(imageType(Buffer.alloc(0)), null);
  });
});

describe('saving images', () => {
  test('saves each image under a name of its own, by its type', async () => {
    const dir = join(tempDir('images-'), 'images');
    const bytes = { [A]: PNG, [B]: JPEG };
    const saved = await saveImages([`![x](${A}) <img alt="../../evil.sh" src="${B}">`], dir, async (url) => bytes[url]);
    assert.deepEqual(readdirSync(dir).sort(), ['image-1.png', 'image-2.jpg']);
    assert.equal(saved.get(A).file, join(dir, 'image-1.png'));
    assert.equal(saved.get(B).file, join(dir, 'image-2.jpg'));
    assert.deepEqual(readFileSync(join(dir, 'image-1.png')), PNG);
  });
  test('the same link twice is downloaded once', async () => {
    const dir = join(tempDir('images-'), 'images');
    const asked = [];
    await saveImages([`![x](${A})`, `<img src="${A}">`], dir, async (url) => { asked.push(url); return PNG; });
    assert.deepEqual(asked, [A]);
  });
  test(`only the first ${MAX_IMAGES} links are downloaded; the rest get a note`, async () => {
    const dir = join(tempDir('images-'), 'images');
    const links = Array.from({ length: MAX_IMAGES + 2 }, (_, i) => `${A}${i}`);
    const asked = [];
    const saved = await saveImages([links.map((l) => `![x](${l})`).join('\n')], dir, async (url) => { asked.push(url); return PNG; });
    assert.deepEqual(asked, links.slice(0, MAX_IMAGES));
    assert.equal(readdirSync(dir).length, MAX_IMAGES);
    for (const l of links.slice(MAX_IMAGES)) assert.match(saved.get(l).note, /more than 3 images/);
  });
  test('a file of the wrong type is not saved', async () => {
    const dir = join(tempDir('images-'), 'images');
    const saved = await saveImages([`![x](${A})`], dir, async () => SVG);
    assert.deepEqual(readdirSync(dir), []);
    assert.match(saved.get(A).note, /not a PNG, JPEG, GIF or WebP image/);
  });
  test('a file over the size cap is not saved', async () => {
    const dir = join(tempDir('images-'), 'images');
    const saved = await saveImages([`![x](${A})`], dir, async () => Buffer.concat([PNG, Buffer.alloc(MAX_BYTES)]));
    assert.deepEqual(readdirSync(dir), []);
    assert.match(saved.get(A).note, /larger than 5 MB/);
  });
  test('a failed download gets a note and the rest go on', async () => {
    const dir = join(tempDir('images-'), 'images');
    const saved = await saveImages([`![x](${A}) ![y](${B})`], dir, async (url) => { if (url === A) throw new Error('HTTP 404'); return GIF; });
    assert.match(saved.get(A).note, /HTTP 404/);
    assert.equal(saved.get(B).file, join(dir, 'image-2.gif'));
  });
  test('images from an earlier run are cleared first', async () => {
    const dir = join(tempDir('images-'), 'images');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'image-3.png'), PNG);
    await saveImages([`![x](${A})`], dir, async () => PNG);
    assert.deepEqual(readdirSync(dir), ['image-1.png']);
  });
  test('no links, no folder', async () => {
    const dir = join(tempDir('images-'), 'images');
    assert.equal((await saveImages(['no pictures'], dir, async () => PNG)).size, 0);
    assert.equal(existsSync(dir), false);
  });
});

describe('the text with the saved files', () => {
  test('a saved link becomes the file; a failed one keeps the link with a note', () => {
    const saved = new Map([[A, { file: '/r/logs/issue-1/images/image-1.png' }], [B, { note: 'HTTP 404' }]]);
    assert.equal(withImages(`![x](${A}) <img src="${B}"> ![again](${A})`, saved),
      `![x](/r/logs/issue-1/images/image-1.png) <img src="${B} (image not loaded: HTTP 404)"> ![again](/r/logs/issue-1/images/image-1.png)`);
  });
  test('text without links is unchanged', () => {
    assert.equal(withImages('plain', new Map([[A, { file: '/x.png' }]])), 'plain');
  });
});

// A fetch stand-in: answers by URL, records every request it got.
const fakeFetch = (answers) => {
  const asked = [];
  const fetch = async (url, opts) => {
    asked.push({ url: String(url), opts });
    const a = answers[String(url)];
    if (!a) throw new Error(`unexpected fetch ${url}`);
    return a();
  };
  return { fetch, asked };
};
const bodyOf = (chunks, pulled = { n: 0 }) => new ReadableStream({ // nothing is read until asked
  pull(c) { if (pulled.n >= chunks.length) c.close(); else c.enqueue(chunks[pulled.n++]); },
}, { highWaterMark: 0 });
const okAnswer = (chunks, headers = {}) => () => new Response(bodyOf(chunks), { status: 200, headers });
const redirect = (to) => () => new Response(null, { status: 302, headers: { location: to } });

describe('downloading', () => {
  test('a plain download sends no login and follows no redirect by itself', async () => {
    const { fetch, asked } = fakeFetch({ [A]: okAnswer([PNG]) });
    assert.deepEqual(await downloadImage(A, { fetch }), PNG);
    assert.equal(asked[0].opts.redirect, 'manual');
    assert.equal(asked[0].opts.headers, undefined);
    assert.equal(asked[0].opts.credentials, 'omit');
    assert.ok(asked[0].opts.signal instanceof AbortSignal);
  });
  test("a redirect to GitHub's own file host is followed", async () => {
    const to = 'https://private-user-images.githubusercontent.com/1/abc.png?jwt=x';
    const { fetch, asked } = fakeFetch({ [A]: redirect(to), [to]: okAnswer([PNG]) });
    assert.deepEqual(await downloadImage(A, { fetch }), PNG);
    assert.deepEqual(asked.map((a) => a.url), [A, to]);
  });
  test('a redirect to another host is refused', async () => {
    const to = 'https://evil.example/x.png';
    const { fetch, asked } = fakeFetch({ [A]: redirect(to) });
    await assert.rejects(downloadImage(A, { fetch }), /redirect to evil\.example/);
    assert.equal(asked.length, 1);
  });
  test('a redirect to plain http is refused', async () => {
    const { fetch } = fakeFetch({ [A]: redirect('http://private-user-images.githubusercontent.com/x.png') });
    await assert.rejects(downloadImage(A, { fetch }), /redirect/);
  });
  test('a link that is no attachment is never fetched', async () => {
    const { fetch, asked } = fakeFetch({});
    await assert.rejects(downloadImage('https://github.com.evil.example/user-attachments/assets/x', { fetch }), /not a GitHub attachment/);
    assert.equal(asked.length, 0);
  });
  test('an error status fails', async () => {
    const { fetch } = fakeFetch({ [A]: () => new Response('no', { status: 404 }) });
    await assert.rejects(downloadImage(A, { fetch }), /HTTP 404/);
  });
  test('the size cap stops the download while it streams', async () => {
    const pulled = { n: 0 };
    const chunk = Buffer.alloc(1024);
    const chunks = Array.from({ length: 100 }, () => chunk);
    const { fetch } = fakeFetch({ [A]: () => new Response(bodyOf(chunks, pulled), { status: 200 }) });
    await assert.rejects(downloadImage(A, { fetch, maxBytes: 4096 }), /larger than/);
    assert.ok(pulled.n < 10, `read ${pulled.n} chunks`);
  });
  test('a declared length over the cap fails before reading', async () => {
    const pulled = { n: 0 };
    const { fetch } = fakeFetch({ [A]: () => new Response(bodyOf([PNG], pulled), { status: 200, headers: { 'content-length': '999999' } }) });
    await assert.rejects(downloadImage(A, { fetch, maxBytes: 4096 }), /larger than/);
    assert.equal(pulled.n, 0);
  });
  test('too many redirects fail', async () => {
    const to = (i) => `https://private-user-images.githubusercontent.com/${i}`;
    const answers = { [A]: redirect(to(0)) };
    for (let i = 0; i < 10; i++) answers[to(i)] = redirect(to(i + 1));
    await assert.rejects(downloadImage(A, { fetch: fakeFetch(answers).fetch }), /too many redirects/);
  });
  test('a download that takes too long fails', async () => {
    const fetch = (url, opts) => new Promise((_, reject) => opts.signal.addEventListener('abort', () => reject(opts.signal.reason)));
    await assert.rejects(downloadImage(A, { fetch, timeoutMs: 20 }), /timed out/);
  });
});
