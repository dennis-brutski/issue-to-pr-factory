import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import NavLinks from './NavLinks.vue';
import PhoneTabs from './PhoneTabs.vue';

const Empty = { template: '<div />' };

async function at(path: string) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/live', name: 'live', component: Empty, meta: { nav: { label: 'Live', icon: 'live' } } },
      { path: '/run/:issue', name: 'run', component: Empty, meta: { navAs: 'live' } },
      { path: '/inbox', name: 'inbox', component: Empty, meta: { nav: { label: 'Inbox', icon: 'inbox' } } },
    ],
  });
  await router.push(path);
  return router;
}

test.each([['NavLinks', NavLinks], ['PhoneTabs', PhoneTabs]])('%s lists only the routes with a nav entry, in order', async (_, Links) => {
  const links = mount(Links, { global: { plugins: [await at('/live')] } });
  expect(links.findAll('a').map((a) => a.text())).toEqual(['Live', 'Inbox']);
  expect(links.findAll('a').map((a) => a.attributes('href'))).toEqual(['/live', '/inbox']);
});

test.each([['NavLinks', NavLinks], ['PhoneTabs', PhoneTabs]])('%s marks the current route', async (_, Links) => {
  const links = mount(Links, { global: { plugins: [await at('/inbox')] } });
  expect(links.findAll('a').map((a) => a.attributes('aria-current'))).toEqual([undefined, 'page']);
});

test('a run page marks Live as current', async () => {
  const links = mount(NavLinks, { global: { plugins: [await at('/run/13')] } });
  expect(links.findAll('a').map((a) => a.attributes('aria-current'))).toEqual(['page', undefined]);
});

test('a link shows its icon', async () => {
  const links = mount(NavLinks, { global: { plugins: [await at('/live')] } });
  expect(links.find('a svg.ico').exists()).toBe(true);
});
