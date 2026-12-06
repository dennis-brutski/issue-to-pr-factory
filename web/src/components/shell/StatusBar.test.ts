import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, type Pinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { nextTick } from 'vue';
import { createMemoryHistory, createRouter, type RouteRecordRaw } from 'vue-router';
import { useCockpitStore } from '../../stores/cockpit';
import type { CockpitState, Run } from '../../types';
import StatusBar from './StatusBar.vue';

const Empty = { template: '<div />' };

function run(issue: number, status: Run['status'] = 'running'): Run {
  return {
    issue, stage: 'implement', title: `Issue ${issue}`, status, startedAt: 0, session: null, step: null, lastStepAt: null,
    endedAt: null, end: null, costUsd: 0, tokensIn: 0, cachedIn: 0, tokensOut: 0, denials: 0, sessions: 0, steps: [], activity: [],
  };
}

function state(over: Partial<CockpitState> = {}): CockpitState {
  return { repo: 'acme/score-pad', phase: 'running', warnings: [], poll: null, nextCheckAt: null, runs: [], ...over };
}

let pinia: Pinia;

function mountBar(s: CockpitState, routes: RouteRecordRaw[] = [{ path: '/live', component: Empty }]) {
  useCockpitStore().receive(s);
  const router = createRouter({ history: createMemoryHistory(), routes });
  return mount(StatusBar, { global: { plugins: [pinia, router] } });
}

const withSettings: RouteRecordRaw[] = [{ path: '/live', component: Empty }, { path: '/settings', component: Empty }];

/** `/api/access` answers this, or with this status; without an answer it never answers. */
function accessAnswers(answer?: { home: string | null } | number) {
  vi.stubGlobal('fetch', (url: string) => {
    if (url !== '/api/access' || answer === undefined) return new Promise(() => {});
    if (typeof answer === 'number') return Promise.resolve(new Response('{"error":"no"}', { status: answer }));
    const home = answer.home;
    return Promise.resolve(new Response(JSON.stringify({
      local: 'http://127.0.0.1:7777', home, homeLink: home && `${home}/?token=t`, fingerprint: '',
    })));
  });
}

beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  accessAnswers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

test('shows the repo', () => {
  expect(mountBar(state()).find('.sb-repo').text()).toBe('acme/score-pad');
});

test('two running runs read "running · 2"', () => {
  const bar = mountBar(state({ runs: [run(1), run(2), run(3, 'done')] }));
  expect(bar.text()).toContain('running · 2');
});

test('the poll line shows without its leading count', () => {
  const text = mountBar(state({ poll: '2 running · plan 5h 54% (resets 14:30) · week 18%' })).text();
  expect(text).toContain('plan 5h 54% (resets 14:30) · week 18%');
  expect(text).not.toContain('2 running');
});

test('a usage-limit wait in the poll line stays visible', () => {
  const text = mountBar(state({ poll: '0 eligible · usage limit until 14:30 · plan 5h 100% (resets 14:30)' })).text();
  expect(text).toContain('usage limit until 14:30 · plan 5h 100% (resets 14:30)');
  expect(text).not.toContain('0 eligible');
});

test('a usage-limit wait in the poll line has its own look', () => {
  const bar = mountBar(state({ poll: '2 running · usage limit until 14:30 · plan 5h 100% (resets 14:30)' }));
  expect(bar.find('.sb-wait').text()).toBe('usage limit until 14:30');
});

test('a poll line without a wait has no wait part', () => {
  const bar = mountBar(state({ poll: '2 running · plan 5h 54%' }));
  expect(bar.find('.sb-wait').exists()).toBe(false);
  expect(bar.findAll('.sb-i')[1].text()).toBe('plan 5h 54%');
});

test('a poll line that is only a wait has no stray separator', () => {
  const bar = mountBar(state({ poll: '0 eligible · usage limit until 14:30' }));
  expect(bar.findAll('.sb-i')[1].text()).toBe('usage limit until 14:30');
});

test('a poll line that is only a count shows no poll text', () => {
  for (const poll of ['0 eligible', '1 running']) {
    const bar = mountBar(state({ poll }));
    expect(bar.text()).not.toContain(poll);
    expect(bar.findAll('.sb-i')).toHaveLength(1);
  }
});

test('a stopped factory has the halted look', () => {
  const bar = mountBar(state({ phase: 'stopped', runs: [run(1)] }));
  expect(bar.find('.sb').classes()).toContain('halted');
  expect(bar.text()).toContain('factory stopped');
  expect(bar.text()).not.toContain('running · 1');
});

test('a stopping factory has the halted look', () => {
  const bar = mountBar(state({ phase: 'stopping' }));
  expect(bar.find('.sb').classes()).toContain('halted');
  expect(bar.text()).toContain('factory stopping');
});

test('a running factory is not halted', () => {
  expect(mountBar(state()).find('.sb').classes()).not.toContain('halted');
});

test('one warning says "1 warning"', () => {
  expect(mountBar(state({ warnings: ['a'] })).find('[data-warnings]').text()).toBe('1 warning');
});

test('two warnings say "2 warnings"', () => {
  expect(mountBar(state({ warnings: ['a', 'b'] })).find('[data-warnings]').text()).toBe('2 warnings');
});

test('no warnings, no button', () => {
  expect(mountBar(state()).find('[data-warnings]').exists()).toBe(false);
});

test('the warnings button opens and closes the warnings', async () => {
  const bar = mountBar(state({ warnings: ['setupHosts is not set: setup has the full network'] }));
  expect(bar.find('[role=dialog]').exists()).toBe(false);
  await bar.find('[data-warnings]').trigger('click');
  expect(bar.find('[role=dialog]').text()).toContain('setupHosts is not set: setup has the full network');
  expect(bar.find('[data-warnings]').attributes('aria-expanded')).toBe('true');
  await bar.find('[data-warnings]').trigger('click');
  expect(bar.find('[role=dialog]').exists()).toBe(false);
});

test('a warning that comes back after none does not open the warnings by itself', async () => {
  const bar = mountBar(state({ warnings: ['a'] }));
  await bar.find('[data-warnings]').trigger('click');
  expect(bar.find('[role=dialog]').exists()).toBe(true);
  useCockpitStore().receive(state({ warnings: [] }));
  await nextTick();
  useCockpitStore().receive(state({ warnings: ['b'] }));
  await nextTick();
  expect(bar.find('[role=dialog]').exists()).toBe(false);
  expect(bar.find('[data-warnings]').attributes('aria-expanded')).toBe('false');
});

test('the home-network link shows only once the settings route exists', async () => {
  accessAnswers({ home: 'https://192.168.1.20:7778' });
  const without = mountBar(state());
  await flushPromises();
  expect(without.find('[data-home]').exists()).toBe(false);
  const bar = mountBar(state(), withSettings);
  await flushPromises();
  expect(bar.find('[data-home]').text()).toBe('home network');
  expect(bar.find('[data-home]').attributes('href')).toBe('/settings');
});

test('without a home network, the bar says the page opens on this computer only, not as a link', async () => {
  accessAnswers({ home: null });
  const bar = mountBar(state(), withSettings);
  await flushPromises();
  const local = bar.find('[data-local]');
  expect(local.text()).toBe('this computer only');
  expect(local.element.tagName).not.toBe('A');
  expect(local.attributes('href')).toBeUndefined();
  expect(local.attributes('title'))
    .toBe('The page opens only on this computer. Set webHost to open it on your phone too (README, Cockpit page)');
  expect(bar.find('[data-home]').exists()).toBe(false);
});

test('with a home network, the bar links to Settings and says so on hover', async () => {
  accessAnswers({ home: 'https://192.168.1.20:7778' });
  const bar = mountBar(state(), withSettings);
  await flushPromises();
  expect(bar.find('[data-home]').text()).toBe('home network');
  expect(bar.find('[data-home]').attributes('href')).toBe('/settings');
  expect(bar.find('[data-home]').attributes('title')).toBe('Also open on your home network: scan the QR code in Settings');
  expect(bar.find('[data-local]').exists()).toBe(false);
});

test('before the addresses come, the bar shows neither home network nor this computer only', async () => {
  const bar = mountBar(state(), withSettings);
  await flushPromises();
  expect(bar.find('[data-home]').exists()).toBe(false);
  expect(bar.find('[data-local]').exists()).toBe(false);
});

test('when reading the addresses fails, the bar shows neither home network nor this computer only', async () => {
  accessAnswers(500);
  const bar = mountBar(state(), withSettings);
  await flushPromises();
  expect(bar.find('[data-home]').exists()).toBe(false);
  expect(bar.find('[data-local]').exists()).toBe(false);
});

test('the theme switch is in the bar', () => {
  expect(mountBar(state()).find('.seg').exists()).toBe(true);
});

test('the bar explains its parts on hover', async () => {
  accessAnswers({ home: 'https://192.168.1.20:7778' });
  const bar = mountBar(state({ poll: '1 running · usage limit until 14:30', warnings: ['a'], runs: [run(1)] }), withSettings);
  await flushPromises();
  expect(bar.find('.sb-repo').attributes('title')).toBe('The repository the factory works on');
  expect(bar.find('.sb-i.run').attributes('title')).toBe('How many runs are going now');
  expect(bar.find('.sb-wait').attributes('title')).toBe('The factory starts nothing until the usage limit resets');
  expect(bar.find('[data-warnings]').attributes('title')).toBe('Show or hide the warnings');
  expect(bar.find('[data-home]').attributes('title')).toBe('Also open on your home network: scan the QR code in Settings');
});

test('a halted factory explains itself on hover', () => {
  expect(mountBar(state({ phase: 'stopped' })).find('.sb-i.strong').attributes('title')).toBe('The factory starts no new runs');
});

test('the bar offers Stop factory, and Kill all now while the factory stops', () => {
  expect(mountBar(state()).find('[data-stop-factory]').text()).toBe('Stop factory');
  expect(mountBar(state({ phase: 'stopping' })).find('[data-kill-all]').text()).toBe('Kill all now');
});

test('the next check time shows right after the running item', () => {
  const at = new Date(2026, 11, 5, 14, 30, 5).getTime();
  const bar = mountBar(state({ poll: '0 eligible · plan 5h 54%', nextCheckAt: at }));
  const items = bar.findAll('.sb-i');
  expect(items[0].text()).toContain('running · 0');
  expect(items[1].text()).toBe('next check 14:30:05');
  expect(items[1].attributes('title')).toBe('When the factory next checks GitHub for labelled issues');
});

test('with no next check there is no next check item', () => {
  const bar = mountBar(state({ poll: '0 eligible · plan 5h 54%', nextCheckAt: null }));
  expect(bar.text()).not.toContain('next check');
  expect(bar.findAll('.sb-i')[1].text()).toBe('plan 5h 54%');
});
