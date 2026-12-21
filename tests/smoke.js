// SMOKE: 1 VU, 3 iterations over the selected endpoints. Does it work at all?
import { sleep } from 'k6';
import { smokeOptions, selectedEndpoints } from '../lib/profile.js';
import { health } from '../lib/endpoints/health.js';
import { chat } from '../lib/endpoints/chat.js';
import { buildSummary } from '../lib/summary.js';

export const options = smokeOptions();
const fns = { health, chat };

export default function () {
  for (const ep of selectedEndpoints()) fns[ep]();
  sleep(1);
}

export function handleSummary(data) { return buildSummary(data, 'smoke'); }
