// The cockpit's web server (ADR 0011): built page files, the live state as a stream,
// and a bare page while the full one is not built. Thin adapter around node:http.
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { gate } from './web-auth.mjs';

/** @typedef {import('./cockpit-types.mjs').CockpitState} CockpitState */
/** @typedef {import('node:http').ServerResponse} Response */

const HOST = '127.0.0.1';
const WAIT_MS = 250;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

/**
 * Start the cockpit server on 127.0.0.1. Every request goes through `gate` first.
 * @param {{ port: number, state: () => CockpitState, dist: string, token: string }} opts
 *   `port` 0 = any free port; `dist` is the folder of built page files
 * @returns {Promise<{ url: string, link: string, changed: () => void, close: () => Promise<void> }>}
 *   `link` holds the token: print it, never log it. `changed()` sends the state to open streams,
 *   at most once per 250 ms and always the last one. `close()` ends the streams and frees the port.
 *   Rejects with `cockpit could not start: port <n> is in use` when the port is taken.
 */
export function startWeb({ port, state, dist, token }) {
  const root = resolve(dist);
  /** @type {Set<Response>} */
  const clients = new Set();
  let self = '';
  /** @type {NodeJS.Timeout | null} */
  let timer = null;

  const send = (/** @type {Response} */ res) => {
    if (res.destroyed || res.writableEnded) return;
    res.write(`event: state\ndata: ${JSON.stringify(state())}\n\n`);
  };

  const server = createServer((req, res) => {
    res.on('error', () => {});
    handle(req, res).catch(() => {
      if (!res.headersSent) json(res, 404, { error: 'not found' });
      else res.destroy();
    });
  });

  /** @param {import('node:http').IncomingMessage} req @param {Response} res */
  async function handle(req, res) {
    const verdict = gate(
      { method: req.method ?? 'GET', url: req.url ?? '/', cookie: req.headers.cookie, origin: req.headers.origin },
      { token, self },
    );
    if (verdict.status === 302) {
      res.writeHead(302, { location: verdict.location, 'set-cookie': verdict.setCookie });
      res.end();
      return;
    }
    if (verdict.status !== 200) {
      json(res, verdict.status, { error: verdict.error });
      return;
    }
    const path = URL.parse(req.url ?? '/', self)?.pathname ?? '';
    if (req.method !== 'GET') return json(res, 404, { error: 'not found' });
    if (path === '/api/events') return stream(req, res);
    if (path.startsWith('/api/')) return json(res, 404, { error: 'not found' });
    const file = inside(root, path === '/' ? '/index.html' : path);
    if (file !== null && (await isFile(file))) {
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
      res.end(await readFile(file));
      return;
    }
    if (path === '/') {
      res.writeHead(200, { 'content-type': TYPES['.html'] });
      res.end(BARE);
      return;
    }
    json(res, 404, { error: 'not found' });
  }

  /** @param {import('node:http').IncomingMessage} req @param {Response} res */
  function stream(req, res) {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    });
    clients.add(res);
    res.on('close', () => clients.delete(res));
    req.on('close', () => clients.delete(res));
    send(res);
  }

  const changed = () => {
    if (timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      for (const res of clients) send(res);
    }, WAIT_MS);
  };

  /** @type {Promise<void> | null} */
  let closing = null;
  const close = () => (closing ??= new Promise((done) => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    for (const res of clients) res.end();
    clients.clear();
    server.close(() => done());
    server.closeAllConnections();
  }));

  return new Promise((ok, fail) => {
    server.once('error', (/** @type {NodeJS.ErrnoException} */ e) => {
      fail(e.code === 'EADDRINUSE' ? new Error(`cockpit could not start: port ${port} is in use`) : e);
    });
    server.listen(port, HOST, () => {
      const address = server.address();
      const actual = typeof address === 'object' && address !== null ? address.port : port;
      self = `http://${HOST}:${actual}`;
      ok({ url: self, link: `${self}/?t=${token}`, changed, close });
    });
  });
}

/** The file a URL path names inside `root`, or null when it would leave `root` or is not valid. */
function inside(root, path) {
  let decoded;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const file = resolve(join(root, `.${decoded}`));
  return file.startsWith(root + sep) ? file : null;
}

async function isFile(file) {
  return (await stat(file).catch(() => null))?.isFile() ?? false;
}

/** @param {Response} res @param {number} status @param {object} body */
function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

// Shown at / until `npm run build` in web/ has made dist/index.html.
const BARE = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>cockpit</title>
<style>body{font:14px/1.5 system-ui,sans-serif;margin:2em}li{font-family:monospace}.w{color:#a60}</style>
</head>
<body>
<h1 id="repo">cockpit</h1>
<p>phase: <b id="phase">…</b></p>
<ul id="warnings" class="w"></ul>
<ul id="runs"></ul>
<p><small>the full page is not built: run <code>npm run build</code> in <code>web/</code></small></p>
<script>
const $ = (id) => document.getElementById(id);
const items = (ul, lines) => ul.replaceChildren(...lines.map((t) => {
  const li = document.createElement('li');
  li.textContent = t;
  return li;
}));
new EventSource('/api/events').addEventListener('state', (e) => {
  const s = JSON.parse(e.data);
  $('repo').textContent = s.repo;
  $('phase').textContent = s.phase;
  items($('warnings'), s.warnings);
  items($('runs'), s.runs.map((r) => '#' + r.issue + ' ' + r.stage + ' ' + r.status
    + ' · ' + (r.step ?? '-') + ' · $' + r.costUsd.toFixed(2) + ' · ' + r.denials + ' denied'));
});
</script>
</body>
</html>
`;
