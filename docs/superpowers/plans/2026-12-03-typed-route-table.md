# Typed Route Table Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One `CockpitApi` table types every cockpit route on the server and in the Vue client.

**Architecture:** The table is a JSDoc typedef in `lib/cockpit-types.mjs`. `cockpitRoutes` is typed from it, so `npm run typecheck` fails when a route answers the wrong shape or is missing. `web/src/api.ts` gets one `call()` whose types come from the same table, checked by `vue-tsc`.

**Tech Stack:** Node ESM with JSDoc (`checkJs`, not strict), Vue 3 + TypeScript (strict), vitest, node:test.

**Spec:** `docs/superpowers/specs/2026-12-03-typed-route-table-design.md`

## Global Constraints

- No new dependency, runtime or dev (AGENTS.md rule 2, ADR 0006). No OpenAPI file, no code generation.
- `lib/` imports only Node's standard library; the table is typedefs only (`export {};` stays the module's only export).
- `/api/events` and `connect()` do not change.
- Errors stay `{ "error": "<one plain sentence>" }`.
- Root checks: `npm test`, `npm run lint`, `npm run typecheck`. Web checks: `npm --prefix web run test`, `npm --prefix web run lint`, `npm --prefix web run typecheck`.
- Commits: short imperative subject, no trailers.

## Review Focus

- A route added to `cockpitRoutes` without a table entry (e.g. #409's history routes landing after this): typecheck must fail with a message naming the missing key. Covered by the mapped type itself; Task 1 Step 4 confirms it.
- A path param missing from `params` in `call()`: the client must not send `/api/items/:n/retry` literally. Task 2 test `call refuses a route with a missing param`.
- `fetch` rejecting (factory stopped, network down): `call()` must resolve `{ ok: false, status: 0, error }`, not throw. Task 2 test `call turns a network failure into an error`.
- A non-JSON error body (a proxy's HTML 502): `call()` must still resolve with a plain error. Task 2 test `call survives an error body that is not JSON`.
- A 401: reported as `{ ok: false, status: 401 }` so the store can show the logged-out page. Task 2 test `call reports a 401`.

---

### Task 1: The route table, and the server held to it

**Files:**
- Modify: `lib/cockpit-types.mjs` (after the `CockpitRoute` typedef, and the `Inbox` typedef)
- Modify: `lib/cockpit-api.mjs:8-9` (typedef imports), `:56-61` (JSDoc of `cockpitRoutes`)
- Modify: `docs/superpowers/specs/2026-12-02-web-cockpit-design.md:76` ("One contract" paragraph)
- Test: `test/cockpit-api.test.mjs`

**Interfaces:**
- Produces, in `lib/cockpit-types.mjs`:
  - `ApiError`: `{ error: string }`
  - `CockpitRouteOf<A>` (`@template A`): `(req: { params: Record<string, number>, body: any, query: URLSearchParams }) => R | Promise<R>` with `R = { status: 200, body: A } | { status: number, body: ApiError }`
  - `CockpitApi`, exactly these keys:

    | Key | `body` | `answer` |
    |---|---|---|
    | `'POST /api/runs/:issue/stop'` | `never` | `{ stopped: number }` |
    | `'GET /api/inbox'` | `never` | `Inbox` |
    | `'POST /api/items/:n/retry'` | `{ answer?: string }` | `{ retried: number }` |
    | `'POST /api/issues/:n/approve'` | `{ stage: 'implement' \| 'explore' }` | `{ approved: number, stage: 'implement' \| 'explore' }` |
    | `'GET /api/items/:n/setup-diff'` | `never` | `{ sha: string, files: string[], diff: string }` |
    | `'POST /api/items/:n/approve-setup'` | `{ sha: string }` | `{ approvedSetup: number, sha: string }` |

  - `CockpitRoutes`: `{ [K in keyof CockpitApi]: CockpitRouteOf<CockpitApi[K]['answer']> }`
- `CockpitRoute` (the loose one) stays: `lib/web.mjs` and `lib/web-routes.mjs` keep using it; `CockpitRoutes` is assignable to `Record<string, CockpitRoute>` (checked).

- [ ] **Step 1: Write the failing type test** in `test/cockpit-api.test.mjs`

```js
/** @typedef {import('../lib/cockpit-types.mjs').CockpitRoutes} CockpitRoutes */

test('the route table rejects a route that answers the wrong shape', () => {
  /** @type {CockpitRoutes['GET /api/inbox']} */
  // @ts-expect-error the inbox answers an Inbox
  const wrong = () => ({ status: 200, body: { stopped: 'none' } });
  /** @type {CockpitRoutes['POST /api/runs/:issue/stop']} */
  const right = () => ({ status: 409, body: { error: '#1 has no session running' } });
  assert.equal(typeof wrong, 'function');
  assert.equal(typeof right, 'function');
});
```

The `@ts-expect-error` line goes between the `@type` comment and the `const` (checked: the type still binds).

- [ ] **Step 2: Run the typecheck to verify it fails**

Run: `npm run typecheck`
Expected: FAIL, `CockpitRoutes` not found in `cockpit-types.mjs`.

- [ ] **Step 3: Add the typedefs to `lib/cockpit-types.mjs` and type `cockpitRoutes`**

Add `ApiError`, `CockpitRouteOf`, `CockpitApi` and `CockpitRoutes` as listed under Interfaces, each with a one-line description. In `lib/cockpit-api.mjs`, import `CockpitRoutes` as the file imports `CockpitRoute`, and change `@returns {Record<string, CockpitRoute>}` to `@returns {CockpitRoutes}`. Drop the `CockpitRoute` import there if nothing else in the file uses it.

- [ ] **Step 4: Run the typecheck and confirm both ways it fails**

Run: `npm run typecheck`
Expected: PASS.
Then, by hand and not committed: rename one key in `CockpitApi` and rerun; expected FAIL naming the route `cockpitRoutes` has that the table lacks. Undo.

- [ ] **Step 5: Update the "One contract" paragraph** in `docs/superpowers/specs/2026-12-02-web-cockpit-design.md:76`

Add one sentence after the first: "The routes are a table too, `CockpitApi`: each route's body and answer; the server's `cockpitRoutes` is typed from it, and the page's `call()` in `web/src/api.ts` reads the same table." Keep "No OpenAPI and no generator".

- [ ] **Step 6: Run the root checks**

Run: `npm test && npm run lint && npm run typecheck`
Expected: all pass. Run `npm --prefix web run typecheck` too: the web project includes `cockpit-types.mjs` and is strict.

- [ ] **Step 7: Commit**

```bash
git add lib/cockpit-types.mjs lib/cockpit-api.mjs test/cockpit-api.test.mjs docs/superpowers/specs/2026-12-02-web-cockpit-design.md
git commit -m "Type the cockpit routes from one table"
```

---

### Task 2: `call()` in the Vue app

**Files:**
- Modify: `web/src/types.ts` (re-exports)
- Modify: `web/src/api.ts` (add `call`)
- Test: `web/src/api.test.ts`

**Interfaces:**
- Consumes: `CockpitApi`, `ApiError` from Task 1.
- Produces, in `web/src/api.ts`:

```ts
export type Answer<K extends keyof CockpitApi> =
  | { ok: true; answer: CockpitApi[K]['answer'] }
  | { ok: false; status: number; error: string };

export function call<K extends keyof CockpitApi>(
  route: K,
  params: Record<string, number>,
  ...body: CockpitApi[K]['body'] extends never ? [] : [CockpitApi[K]['body']]
): Promise<Answer<K>>;
```

  Reads take no body argument; writes require theirs (the rest-tuple makes `call('POST /api/issues/:n/approve', { n: 3 })` a type error).

- [ ] **Step 1: Write the failing tests** in `web/src/api.test.ts`

Stub `fetch` with `vi.stubGlobal` the way the file already does, recording `(url, init)`. Tests and their assertions:

- `call fills the path and sends the body as JSON`: `call('POST /api/issues/:n/approve', { n: 7 }, { stage: 'explore' })` with a 200 `{ approved: 7, stage: 'explore' }` → fetch got url `/api/issues/7/approve`, `method: 'POST'`, header `content-type: application/json`, body `'{"stage":"explore"}'`; result `{ ok: true, answer: { approved: 7, stage: 'explore' } }`.
- `call reads without a body`: `call('GET /api/inbox', {})` → url `/api/inbox`, `method: 'GET'`, no `body` in init.
- `call returns the error of a 409 and a 502`: status 409 body `{ error: 'the branch moved; read the new diff first' }` → `{ ok: false, status: 409, error: 'the branch moved; read the new diff first' }`; same for 502.
- `call reports a 401`: status 401 → `{ ok: false, status: 401 }` with `error` a non-empty string.
- `call turns a network failure into an error`: fetch rejects → `{ ok: false, status: 0, error: 'could not reach the factory' }`.
- `call survives an error body that is not JSON`: status 502, `json()` rejects → `{ ok: false, status: 502, error: 'the factory answered 502' }`.
- `call refuses a route with a missing param`: `call('POST /api/runs/:issue/stop', {})` rejects with an Error naming `issue`; fetch is not called.
- Type-only, at the end of the file: `// @ts-expect-error a write needs its body` above `void call('POST /api/issues/:n/approve', { n: 1 });` inside a test that never awaits it (stub fetch first).

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm --prefix web run test -- src/api.test.ts`
Expected: FAIL, `call` is not exported.

- [ ] **Step 3: Re-export the types and implement `call`**

`web/src/types.ts`: add `CockpitApi` and `ApiError` to the existing `export type { … }` line. In `web/src/api.ts`, `call` splits the key at the first space into method and path, replaces each `:name` from `params` (throws `Error('call ' + route + ': no value for :' + name)` when missing), sends JSON only when a body was given, and maps the answer as the tests say. Plain sentences exactly as in the tests. JSDoc like `connect()`: summary, what each `ok: false` status means (0 = no answer, 401 = new token), that it never throws for HTTP errors, only for a missing param. Keep the file's first-line comment true: it is still the only place that calls `fetch`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm --prefix web run test -- src/api.test.ts`
Expected: PASS.

- [ ] **Step 5: Run the web checks and the root typecheck**

Run: `npm --prefix web run test && npm --prefix web run lint && npm --prefix web run typecheck && npm run typecheck`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add web/src/api.ts web/src/api.test.ts web/src/types.ts
git commit -m "Call cockpit routes through one typed function"
```
