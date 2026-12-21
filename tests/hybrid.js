// HYBRID: server load (profile rates) + one real browser together.
// Compare ux_time_to_reply here with the browser-only run to see what load does to the user.
import { loadOptions } from '../lib/profile.js';
import { browserScenario, browserThresholds } from '../lib/browser.js';
import { buildSummary } from '../lib/summary.js';
export { health } from '../lib/endpoints/health.js';
export { chat } from '../lib/endpoints/chat.js';
export { ui } from '../lib/browser.js';

const load = loadOptions();
const duration = __ENV.DURATION || '1m';
for (const s of Object.values(load.scenarios)) s.duration = duration;

export const options = {
  scenarios: { ...load.scenarios, ui: browserScenario(duration) },
  thresholds: { ...load.thresholds, ...browserThresholds },
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(75)', 'p(90)', 'p(95)', 'p(99)'],
};

export function handleSummary(data) { return buildSummary(data, 'hybrid'); }
