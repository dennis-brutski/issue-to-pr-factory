import { mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
import LoggedOut from './LoggedOut.vue';

function fakeWidth(width: number) {
  vi.stubGlobal('matchMedia', (media: string) => {
    const max = /max-width:\s*([\d.]+)px/.exec(media);
    const min = /min-width:\s*([\d.]+)px/.exec(media);
    return {
      media,
      matches: (!max || width <= Number(max[1])) && (!min || width >= Number(min[1])),
      addEventListener() {},
      removeEventListener() {},
    };
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

test('on a desk the page says to open the printed link, with this page as the example', () => {
  fakeWidth(1440);
  const page = mount(LoggedOut);
  expect(page.find('h1').text()).toBe('Open the link the factory printed in the terminal.');
  expect(page.text()).toContain('This page never asks for a password.');
  expect(page.find('.term').text()).toBe(`cockpit: ${location.origin}/?t=…`);
});

test('on a phone the page says to scan the QR code or open the home-network link', () => {
  fakeWidth(390);
  const page = mount(LoggedOut);
  expect(page.find('h1').text()).toBe(
    'Scan the QR code under Settings → Access on your computer, or open the home-network link the terminal printed.',
  );
  expect(page.text()).toContain('Either way you are logged in without typing the token.');
  expect(page.find('.term').text()).toBe(`cockpit (home network): ${location.origin}/?t=…`);
});
