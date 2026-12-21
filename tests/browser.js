// BROWSER: real Chromium, 1 VU for 1m. Web Vitals (LCP, FCP, CLS, TTFB, INP) + Enter -> reply time.
import { browserScenario, browserThresholds } from '../lib/browser.js';
import { buildSummary } from '../lib/summary.js';
export { ui } from '../lib/browser.js';

export const options = {
  scenarios: { ui: browserScenario(__ENV.BROWSER_DURATION || '1m') },
  thresholds: browserThresholds,
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(75)', 'p(90)', 'p(95)', 'p(99)'],
};

export function handleSummary(data) { return buildSummary(data, 'browser'); }
