import { expect, test } from 'vitest';
import { createMemoryHistory } from 'vue-router';
import { createAppRouter } from './router';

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

test('Live is in the navigation, the run page is not', () => {
  const router = createAppRouter(createMemoryHistory());
  expect(router.options.routes.filter((r) => r.meta?.nav).map((r) => r.meta?.nav?.label)).toEqual(['Live']);
});
