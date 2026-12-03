// The only place that calls fetch or EventSource.
import type { CockpitState } from './types';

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
