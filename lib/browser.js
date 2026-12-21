// Shared browser flow: open the chat page, send a message, measure Enter -> bot reply visible.
import { browser } from 'k6/browser';
import { check } from 'k6';
import { Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://host.docker.internal:8000';
export const timeToReply = new Trend('ux_time_to_reply', true);

export const browserThresholds = {
  browser_web_vital_lcp: ['p(75)<2500'],
  browser_web_vital_fcp: ['p(75)<1800'],
  browser_web_vital_cls: ['p(75)<0.1'],
  browser_web_vital_ttfb: ['p(75)<800'],
  browser_web_vital_inp: ['p(75)<200'],
  ux_time_to_reply: ['p(95)<8000'],
};

export function browserScenario(duration = '1m') {
  return { executor: 'constant-vus', vus: 1, duration, exec: 'ui',
    options: { browser: { type: 'chromium' } } };
}

export async function ui() {
  const page = await browser.newPage();
  try {
    await page.goto(BASE_URL);
    const input = page.locator('textarea');
    await input.fill('Paket saya belum sampai');
    const start = Date.now();
    await page.keyboard.press('Enter');
    const reply = page.locator('.msg.bot:not(.typing)');
    await reply.waitFor({ state: 'visible', timeout: 60000 });
    timeToReply.add(Date.now() - start);
    check(await reply.textContent(), { 'reply not empty': (t) => t.trim().length > 0 });
  } finally {
    await page.close();
  }
}
