// CAMPAIGN: spike to the forecast rate, hold it, then step to 1.5x to find the breaking point.
// Each phase is its own scenario tagged step=spike|hold|step|down, so the summary reports per step.
// Rerun only failed endpoints with ENDPOINTS=chat. Durations: SPIKE, HOLD, STEP, RAMPDOWN, STEP_MULT.
import { campaignOptions } from '../lib/profile.js';
import { buildSummary } from '../lib/summary.js';
export { health } from '../lib/endpoints/health.js';
export { chat } from '../lib/endpoints/chat.js';

export const options = campaignOptions();

export function handleSummary(data) { return buildSummary(data, 'campaign'); }
