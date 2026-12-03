import { expect, test } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import { createAppRouter, hasSettings } from './router';
import LiveDesk from './views/LiveDesk.vue';
import SettingsPage from './views/SettingsPage.vue';

test('/ goes to /live', async () => {
  const router = createAppRouter(createMemoryHistory());
  await router.push('/');
  expect(router.currentRoute.value.path).toBe('/live');
});

test('/run/13 is a run page with its issue', async () => {
  const router = createAppRouter(createMemoryHistory());
  await router.push('/run/13');
  expect(router.currentRoute.value.name).toBe('run');
  expect(router.currentRoute.value.params.issue).toBe('13');
});

test('Live and Settings are in the navigation, the run page is not', () => {
  const router = createAppRouter(createMemoryHistory());
  expect(router.options.routes.filter((r) => r.meta?.nav).map((r) => r.meta?.nav)).toEqual([
    { label: 'Live', icon: 'live' }, { label: 'Settings', icon: 'settings' },
  ]);
});

test('/settings shows the Settings page', async () => {
  const router = createAppRouter(createMemoryHistory());
  await router.push('/settings');
  expect(router.currentRoute.value.matched[0].components?.default).toBe(SettingsPage);
});

test('hasSettings is true only once the settings route exists', () => {
  const Empty = { template: '<div />' };
  expect(hasSettings(createRouter({ history: createMemoryHistory(), routes: [{ path: '/live', component: Empty }] }))).toBe(false);
  expect(hasSettings(createAppRouter(createMemoryHistory()))).toBe(true);
  const withSettings = createRouter({ history: createMemoryHistory(), routes: [{ path: '/settings', component: Empty }] });
  expect(hasSettings(withSettings)).toBe(true);
});

test('/live shows the Live desk', async () => {
  const router = createAppRouter(createMemoryHistory());
  await router.push('/live?run=13');
  expect(router.currentRoute.value.matched[0].components?.default).toBe(LiveDesk);
});
