import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { connect } from './api';

class FakeEventSource {
  static last: FakeEventSource;
  url: string;
  closed = false;
  onerror: (() => void) | null = null;
  listeners: Record<string, ((e: MessageEvent) => void)[]> = {};
  constructor(url: string) {
    this.url = url;
    FakeEventSource.last = this;
  }
  addEventListener(type: string, fn: (e: MessageEvent) => void) {
    (this.listeners[type] ??= []).push(fn);
  }
  close() {
    this.closed = true;
  }
  emit(type: string, data: string) {
    for (const fn of this.listeners[type] ?? []) fn(new MessageEvent(type, { data }));
  }
  fail() {
    this.onerror?.();
  }
}

let calls: string[];
let fetchUrls: string[];
let aborted: boolean;

function fakeFetch(status: number) {
  vi.stubGlobal('fetch', (url: string, init?: { signal?: AbortSignal }) => {
    fetchUrls.push(url);
    init?.signal?.addEventListener('abort', () => { aborted = true; });
    return Promise.resolve({ status });
  });
}

const on = {
  state: (s: unknown) => calls.push(`state ${JSON.stringify(s)}`),
  lost: () => calls.push('lost'),
  loggedOut: () => calls.push('loggedOut'),
};

beforeEach(() => {
  calls = [];
  fetchUrls = [];
  aborted = false;
  vi.stubGlobal('EventSource', FakeEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('a state event reaches state() parsed', () => {
  fakeFetch(200);
  connect(on);
  expect(FakeEventSource.last.url).toBe('/api/events');
  FakeEventSource.last.emit('state', '{"repo":"acme/score-pad","runs":[]}');
  expect(calls).toEqual(['state {"repo":"acme/score-pad","runs":[]}']);
});

test('an error while the factory still knows us only calls lost()', async () => {
  fakeFetch(200);
  connect(on);
  FakeEventSource.last.fail();
  await vi.waitFor(() => expect(fetchUrls).toEqual(['/api/events']));
  await new Promise((r) => setTimeout(r, 0));
  expect(calls).toEqual(['lost']);
  expect(FakeEventSource.last.closed).toBe(false);
  expect(aborted).toBe(true);
});

test('an error with a 401 calls lost() then loggedOut() and closes the source', async () => {
  fakeFetch(401);
  connect(on);
  FakeEventSource.last.fail();
  await vi.waitFor(() => expect(calls).toEqual(['lost', 'loggedOut']));
  expect(FakeEventSource.last.closed).toBe(true);
  expect(aborted).toBe(true);
});

test('a failed status check counts as offline only', async () => {
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('network')));
  connect(on);
  FakeEventSource.last.fail();
  await new Promise((r) => setTimeout(r, 0));
  expect(calls).toEqual(['lost']);
});

test('the returned function closes the source', () => {
  fakeFetch(200);
  const close = connect(on);
  close();
  expect(FakeEventSource.last.closed).toBe(true);
});
