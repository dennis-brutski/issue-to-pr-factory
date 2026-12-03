# One typed route table for the cockpit API

## Why

Every cockpit route should be typed end to end from one place: path, method, body, answer and errors.
Today only the answer shapes are typed (`lib/cockpit-types.mjs`), and the server's routes are not checked
against them: `cockpitRoutes` returns `Record<string, CockpitRoute>` with `body: unknown`. Each new route
would also mean another hand-written `fetch` in `web/src/api.ts`.

## Goals

- One table, `CockpitApi`, describes every route: its key (`'POST /api/items/:n/retry'`), its body and its answer.
- The server is held to it: a route that answers the wrong shape, or a route missing from the table, fails `npm run typecheck`.
- The Vue app calls every route through one typed function; its types come from the same table, so a change fails `vue-tsc` in `web/`.

## Not doing

- No OpenAPI file, no code generation, no new dependency (AGENTS.md rule 2, ADR 0006).
- No runtime validation of answers in the client.
- `/api/events` (the SSE stream) and `connect()` stay as they are.

## Approaches

- **A. Typed route table, no generator (picked).** The table lives with the other typedefs; server and client both read it. Nothing new to install, keeps the cockpit spec's "no OpenAPI and no generator".
- **B. Hand-written `openapi.yaml` and a generated client** (`openapi-typescript`, `openapi-fetch`). A real spec file and the standard toolchain, but two new dev dependencies (would change ADR 0006 and AGENTS.md rule 2) and two descriptions of the same shapes that can drift.
- **C. Generate OpenAPI from the table in A** with a small script of our own. Possible later, if a consumer outside this repo appears; A is the groundwork for it.

The owner picked A: best practice for one client in the same repo and language is shared types end to end.

## Design

1. **`lib/cockpit-types.mjs`** gets:
   - `ApiError`: `{ error: string }`.
   - `CockpitApi`: one entry per route in `cockpitRoutes`, keyed exactly as the server keys it, each `{ body, answer }`. `body` is `never` for reads.
   - `CockpitRoute` becomes generic over the answer: a 200 carries the route's `answer`; 400, 404, 409 and 502 carry `ApiError`.
2. **`lib/cockpit-api.mjs`**: the JSDoc return type of `cockpitRoutes` becomes `{ [K in keyof CockpitApi]: CockpitRoute<CockpitApi[K]['answer']> }`. Checked to work under the repo's `checkJs` without strict mode.
3. **`web/src/api.ts`** gets `call(route, params, body?)`:
   - fills the path's `:name` parts from `params`, sends `body` as JSON for writes;
   - returns `{ ok: true, answer } | { ok: false, status, error }`; it never throws for an HTTP error;
   - a 401 means the token changed, as in `connect()`.
   - `web/src/types.ts` re-exports `CockpitApi` and `ApiError`.
4. **Tests**: `web/src/api.test.ts` gets cases for `call` (path filled in, body sent, a 200, a 409, a 502, a 401). The typecheck on each side catches drift.
5. **`docs/superpowers/specs/2026-12-02-web-cockpit-design.md`**: the "One contract" paragraph also names the route table.

## Left to the builder

- What `call` does on a 401 beyond reporting it (reuse the store's logged-out path or return it as an error).
- How a network failure (fetch rejects) shows: my call is `{ ok: false, status: 0, error: <plain sentence> }`.
- Moving existing route answers into named typedefs where that reads better.
