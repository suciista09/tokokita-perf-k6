// LOAD (regression): constant arrival rate per endpoint at the profile rates, SLOs from the profile.
// Use after a migration/upgrade, on the affected endpoints only (ENDPOINTS=...). Compare with last baseline run.
import { loadOptions } from '../lib/profile.js';
import { buildSummary } from '../lib/summary.js';
export { health } from '../lib/endpoints/health.js';
export { chat } from '../lib/endpoints/chat.js';

export const options = loadOptions();

export function handleSummary(data) { return buildSummary(data, 'load'); }
