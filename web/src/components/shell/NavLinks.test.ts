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

test('NavLinks shows how many wait on the Inbox link, and no badge when none', async () => {
  const router = await at('/live');
  const links = mount(NavLinks, { props: { waiting: 3 }, global: { plugins: [router] } });
  const badge = links.findAll('a')[1].find('.badge');
  expect(badge.text()).toBe('3');
  expect(badge.attributes('aria-label')).toBe('3 waiting');
  expect(links.findAll('a')[0].find('.badge').exists()).toBe(false);
  expect(mount(NavLinks, { props: { waiting: 0 }, global: { plugins: [router] } }).find('.badge').exists()).toBe(false);
});

test('PhoneTabs shows how many wait on the Inbox tab', async () => {
  const router = await at('/live');
  const tabs = mount(PhoneTabs, { props: { waiting: 2 }, global: { plugins: [router] } });
  expect(tabs.findAll('a')[1].find('.tb').text()).toBe('2');
  expect(tabs.findAll('.tb')).toHaveLength(1);
});

test.each([['NavLinks', NavLinks], ['PhoneTabs', PhoneTabs]])('%s says what each page holds on hover', async (_, Links) => {
  const links = mount(Links, { global: { plugins: [await at('/live')] } });
  expect(links.findAll('a').map((a) => a.attributes('title'))).toEqual(['Runs going now', 'What waits for you']);
});

test('the Inbox badge says how many wait on hover', async () => {
  const links = mount(NavLinks, { props: { waiting: 3 }, global: { plugins: [await at('/live')] } });
  expect(links.find('.badge').attributes('title')).toBe('3 wait for you');
});
