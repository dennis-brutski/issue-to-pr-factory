// What the scripts that drive the page in a browser share: how to log in, and how to open a screen and wait until it has its data.
import type { BrowserContext, Page } from 'playwright';

/**
 * Logs a browser context in to a fake through its link, as the owner does. Do it once for each fake, before a page of it opens.
 * Throws when the server does not take the link.
 * @param context the browser context that gets the cookie
 * @param link the fake's link, with its token
 * @returns once the context has the cookie; no page is opened
 */
export async function logIn(context: BrowserContext, link: string): Promise<void> {
  const answer = await context.request.get(link);
  if (!answer.ok()) throw new Error(`the link was refused: ${answer.status()}`);
}

/**
 * What shows once Live has its data at this width: the inbox's cards under "Waits for you" (on a desk, where Live has
 * no inbox, the nav's badge), and at 3200 px and up the last 30 days too.
 * @param width the viewport's width in CSS pixels
 * @returns the selectors to wait for, in order
 */
export const liveReady = (width: number) => [
  width < 640 || width >= 2000 ? '[aria-label="Waits for you"] .ic' : '.badge',
  ...(width >= 3200 ? ['[aria-label="Last 30 days"] .tile'] : []),
];

/**
 * Opens `url` and waits for each of `ready`. Throws when the page stays empty (a build or connect
 * error) or a selector does not show within 10 seconds, instead of letting a blank page be saved.
 * @param page the browser tab
 * @param url the page's address
 * @param ready the selectors to wait for, in order
 * @returns once the screen is ready to shoot
 */
export async function openReady(page: Page, url: string, ready: string[]): Promise<void> {
  await page.goto(url, { waitUntil: 'load' }); // never 'networkidle': the live stream stays open
  await page.waitForFunction(() => (document.querySelector('#app')?.children.length ?? 0) > 0, null, { timeout: 10_000 });
  for (const selector of ready) await page.waitForSelector(selector, { timeout: 10_000 });
}
