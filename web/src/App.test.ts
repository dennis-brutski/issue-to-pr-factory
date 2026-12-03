import { mount } from '@vue/test-utils';
import { createPinia, type Pinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import App from './App.vue';
import { useCockpitStore } from './stores/cockpit';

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
}

let pinia: Pinia;

function mountApp() {
  return mount(App, { global: { plugins: [pinia] } });
}

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  vi.stubGlobal('EventSource', FakeEventSource);
  vi.stubGlobal('fetch', () => Promise.resolve({ status: 200 }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

test('the app mounts and names itself', () => {
  expect(mountApp().find('h1').text()).toBe('Cockpit');
});

test('the showcase shows every base part', () => {
  const app = mountApp();
  for (const selector of ['.card', '.btn-primary', '.btn-danger', '.chip-fac', '.p-draft', '.dot.run', '.live', '.tag', 'svg.ico']) {
    expect(app.find(selector).exists(), selector).toBe(true);
  }
});

test('the showcase switches between light and dark', async () => {
  const app = mountApp();
  await app.find('[data-theme-pick=light]').trigger('click');
  expect(document.documentElement.dataset.theme).toBe('light');
  await app.find('[data-theme-pick=dark]').trigger('click');
  expect(document.documentElement.dataset.theme).toBe('dark');
});

test('the app applies the stored theme', () => {
  localStorage.setItem('cockpit-theme', 'dark');
  mountApp();
  expect(document.documentElement.dataset.theme).toBe('dark');
});

test('the app follows the stream while mounted', () => {
  const app = mountApp();
  const source = FakeEventSource.last;
  expect(source.url).toBe('/api/events');
  for (const fn of source.listeners.state ?? []) {
    fn(new MessageEvent('state', { data: '{"repo":"acme/score-pad","phase":"running","warnings":[],"poll":null,"runs":[]}' }));
  }
  expect(useCockpitStore().connection).toBe('live');
  expect(useCockpitStore().state?.repo).toBe('acme/score-pad');
  app.unmount();
  expect(source.closed).toBe(true);
});

test('with the store logged out, the page says to open the printed link', async () => {
  const app = mountApp();
  useCockpitStore().loggedOut();
  await app.vm.$nextTick();
  expect(app.text()).toContain('Open the link the factory printed in the terminal.');
  expect(app.find('h1').text()).not.toBe('Cockpit');
});

test('offline, the frame is dimmed', async () => {
  const app = mountApp();
  expect(app.find('.app').classes()).not.toContain('is-off');
  useCockpitStore().lost();
  await app.vm.$nextTick();
  expect(app.find('.app').classes()).toContain('is-off');
});
