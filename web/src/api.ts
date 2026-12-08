// The only place that calls fetch or EventSource.
import type { CockpitApi, CockpitState, Inbox } from './types';

/**
 * Follows the factory's live state on `/api/events`.
 * On an error it calls `lost()`, then asks the stream once with `fetch` and reads only the status:
 * a 401 means the factory has a new token, so it calls `loggedOut()` and stops listening.
 * @param on what to call with each state, when the stream is lost and when the login no longer holds
 * @returns a function that closes the stream and any status check under way
 */
export function connect(on: { state(s: CockpitState): void; lost(): void; loggedOut(): void }): () => void {
  const source = new EventSource('/api/events');
  const checks = new Set<AbortController>();
  let closed = false;

  source.addEventListener('state', (e) => on.state(JSON.parse((e as MessageEvent<string>).data)));
  source.onerror = () => {
    if (closed) return;
    on.lost();
    const check = new AbortController();
    checks.add(check);
    fetch('/api/events', { signal: check.signal })
      .then((res) => {
        if (closed || res.status !== 401) return;
        close();
        on.loggedOut();
      })
      .catch(() => {})
      .finally(() => {
        check.abort();
        checks.delete(check);
      });
  };

  function close() {
    closed = true;
    source.close();
    for (const check of checks) check.abort();
  }
  return close;
}

/** What a route answered: its answer, or the status and the server's error (status 0 when the factory could not be reached). */
export type Answer<K extends keyof CockpitApi> =
  | { ok: true; answer: CockpitApi[K]['answer'] }
  | { ok: false; status: number; error: string };

/** The `:name` parts of a route's path. */
type PathNames<S extends string> = S extends `${string}:${infer N}/${infer R}`
  ? N | PathNames<R>
  : S extends `${string}:${infer N}` ? N : never;

/** The query string a route reads, as CockpitApi types it; none for most. */
type Query<K extends keyof CockpitApi> = CockpitApi[K] extends { query: infer Q } ? Q : Record<never, never>;

/** What a route takes besides its body: a value for each `:name` in its path, and its query string. None is `{}` only. */
export type Params<K extends keyof CockpitApi> = [PathNames<K> | keyof Query<K>] extends [never]
  ? Record<string, never>
  : { [N in PathNames<K>]: string | number } & { [Q in keyof Query<K>]?: Query<K>[Q] | undefined };

/**
 * The path a route asks: each `:name` filled in, and the other params in the query string. Also the key of a kept read.
 * @param route the key, like `'GET /api/history/:issue'`
 * @param params a value for each `:name` in the path; a missing one throws. A query param left undefined is left out.
 * @returns the path, like `/api/history/409` or `/api/stats?days=30`
 */
export function pathOf<K extends keyof CockpitApi>(route: K, params: Params<K>): string {
  const values = params as Record<string, string | number | undefined>;
  const used = new Set<string>();
  const path = route.slice(route.indexOf(' ') + 1).replace(/:(\w+)/g, (_, name: string) => {
    if (values[name] === undefined) throw new Error(`${route} needs a value for :${name}`);
    used.add(name);
    return encodeURIComponent(values[name]);
  });
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) if (!used.has(name) && value !== undefined) query.set(name, String(value));
  const text = query.toString();
  return text ? `${path}?${text}` : path;
}

/**
 * Calls a cockpit route, typed by its key in CockpitApi. Never throws for an HTTP error or a lost network.
 * @param route the key, like `'POST /api/issues/:n/approve'`
 * @param params a value for each `:name` in the path, and the route's query params; a missing `:name` throws, and nothing is sent
 * @param body the route's JSON body; a read takes none, and every write says it is JSON, with or without one
 * @returns the answer, or the status and the server's error; status 0 and "The factory did not answer." when it could not be reached
 */
export function call<K extends keyof CockpitApi>(
  route: K,
  params: Params<K>,
  ...body: CockpitApi[K]['body'] extends never ? [] : [CockpitApi[K]['body']]
): Promise<Answer<K>> {
  const method = route.slice(0, route.indexOf(' '));
  const path = pathOf(route, params);
  // The server refuses a write that is not JSON, even one without a body: it reads an empty body as {}.
  const init: RequestInit =
    method === 'GET' ? { method } : { method, headers: { 'content-type': 'application/json' } };
  if (body.length) init.body = JSON.stringify(body[0]);
  return send<K>(path, init);
}

/**
 * Stops a run's session, as `k` does in the terminal: the run parks and keeps its work. Never throws.
 * @param issue the run's issue
 * @returns ok, or the server's error; "The factory did not answer." when it could not be reached
 */
export async function stopRun(issue: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const init: RequestInit = { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' };
  const r = await send<'POST /api/runs/:issue/stop'>(`/api/runs/${issue}/stop`, init);
  if (r.ok) return { ok: true };
  return { ok: false, error: r.error };
}

/** An inbox call's answer: ok with what the server sent, or the error to show. */
export type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

/** Turns a route's answer into a Result; a lost factory gets its own words. */
async function result<K extends keyof CockpitApi, T>(sent: Promise<Answer<K>>, ok: (a: CockpitApi[K]['answer']) => T): Promise<Result<T>> {
  const r = await sent;
  if (r.ok) return { ok: true, ...ok(r.answer) };
  return { ok: false, error: r.error };
}

/**
 * Stops the factory, as Ctrl-C does in the terminal: the first time it starts no new runs and lets the running agents
 * finish; once it is stopping (also after Ctrl-C), it kills every agent and exits. Never throws.
 * @returns the step the factory took, or the server's error
 */
export function stopFactory(): Promise<Result<{ step: 'finish' | 'kill' }>> {
  return result(call('POST /api/factory/stop', {}), (a) => a);
}

/**
 * Everything that waits for the owner. Never throws.
 * @returns the inbox, or the error to show
 */
export function inbox(): Promise<Result<{ inbox: Inbox }>> {
  return result(call('GET /api/inbox', {}), (answer) => ({ inbox: answer }));
}

/**
 * Retries a stopped item, as removing needs-human by hand does; with an answer, posts it as a comment first. Never throws.
 * @param n the issue or pull request
 * @param answer the owner's answer; left out for a plain retry
 * @returns ok, or the server's error (a 409 when it no longer waits)
 */
export function retry(n: number, answer?: string): Promise<Result<{ retried: number }>> {
  return result(call('POST /api/items/:n/retry', { n }, answer === undefined ? {} : { answer }), (a) => a);
}

/**
 * Approves a ready issue for a stage: the factory adds that stage's trigger label. Never throws.
 * @param n the issue
 * @param stage implement or explore
 * @returns ok, or the server's error
 */
export function approveIssue(n: number, stage: 'implement' | 'explore'): Promise<Result<{ approved: number; stage: 'implement' | 'explore' }>> {
  return result(call('POST /api/issues/:n/approve', { n }, { stage }), (a) => a);
}

/**
 * Puts a ready issue in the backlog, or takes it back to ready: the factory adds or removes the backlog label. Never throws.
 * @param n the issue
 * @param backlog true to put it in the backlog, false to take it out
 * @returns ok, or the server's error (a 409 when the issue is not ready, or not in the backlog)
 */
export function backlogIssue(n: number, backlog: boolean): Promise<Result<{ number: number; backlog: boolean }>> {
  return result(call('POST /api/issues/:n/backlog', { n }, { backlog }), (a) => a);
}

/**
 * The protected files' diff of a stop before setup. Never throws.
 * @param n the item
 * @returns the full commit sha, the files the stop lists and the diff text, or the server's error
 */
export function setupDiff(n: number): Promise<Result<{ sha: string; files: string[]; diff: string }>> {
  return result(call('GET /api/items/:n/setup-diff', { n }), (a) => a);
}

/**
 * Approves setup with network for one commit (ADR 0007). Never throws.
 * @param n the item
 * @param sha the full commit sha whose diff the owner read
 * @returns ok, or the server's error (a 409 when the branch moved)
 */
export function approveSetup(n: number, sha: string): Promise<Result<{ approvedSetup: number; sha: string }>> {
  return result(call('POST /api/items/:n/approve-setup', { n }, { sha }), (a) => a);
}

/**
 * The Stats page's numbers over the last `days` days, today included. Never throws.
 * @param days the period
 * @param fresh whether the server reads gh again instead of using what it kept (`?fresh=1`)
 * @returns the stats, or the status and the server's error (status 0 when the factory could not be reached)
 */
export function stats(days: 7 | 30 | 90, fresh = false): Promise<Answer<'GET /api/stats'>> {
  return call('GET /api/stats', { days, fresh: fresh ? 1 : undefined });
}

async function send<K extends keyof CockpitApi>(path: string, init: RequestInit): Promise<Answer<K>> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    return { ok: false, status: 0, error: 'The factory did not answer.' };
  }
  if (res.ok) {
    try {
      return { ok: true, answer: await res.json() };
    } catch {
      return { ok: false, status: res.status, error: 'The factory did not answer with JSON.' };
    }
  }
  let error = `the factory answered ${res.status}`;
  try {
    const told = await res.json();
    if (typeof told?.error === 'string') error = told.error;
  } catch {
    // not JSON: the status says it
  }
  return { ok: false, status: res.status, error };
}

/** Every setting, with its source, when a change applies and, for the ones the page may change, what the files say. */
export function settings(): Promise<Answer<'GET /api/settings'>> {
  return call('GET /api/settings', {});
}

/**
 * Changes one operating setting. The server checks it and refuses the trust settings.
 * @param key the setting's name
 * @param value its new value, as the server's type check takes it
 * @returns every setting after the change, or the server's reason it refused
 */
export function changeSetting(key: string, value: unknown): Promise<Answer<'PATCH /api/settings'>> {
  return call('PATCH /api/settings', {}, { [key]: value });
}

/**
 * Takes the page's change of a setting back, so the files' value is used again.
 * @param key the setting's name
 * @returns every setting after the reset, or the server's error (404 when the page did not change it)
 */
export function resetSetting(key: string): Promise<Answer<'DELETE /api/settings/:key'>> {
  return call('DELETE /api/settings/:key', { key });
}

/** The cockpit's addresses: this computer's link and, with the home network, its link, the link with the token and the fingerprint. */
export function access(): Promise<Answer<'GET /api/access'>> {
  return call('GET /api/access', {});
}

/**
 * Every past run, newest first, with its title, stage and outcome.
 * @param fresh whether the server reads gh again instead of using what it kept (`?fresh=1`)
 * @returns the runs, or why they could not be read
 */
export function history(fresh = false): Promise<Answer<'GET /api/history'>> {
  return call('GET /api/history', { fresh: fresh ? 1 : undefined });
}

/**
 * One issue's runs in full, oldest first, with the owner's waits.
 * @param issue the issue's number
 * @param fresh whether the server reads gh again instead of using what it kept (`?fresh=1`)
 * @returns the runs, or why they could not be read: a 404 when the issue has no run logs
 */
export function historyRun(issue: number, fresh = false): Promise<Answer<'GET /api/history/:issue'>> {
  return call('GET /api/history/:issue', { issue, fresh: fresh ? 1 : undefined });
}
