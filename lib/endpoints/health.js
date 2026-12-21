// Endpoint module: GET /health. Request, tag, checks, own Trends.
import http from 'k6/http';
import { check } from 'k6';
import { Trend } from 'k6/metrics';
import { recordErrors } from '../metrics.js';

const BASE_URL = __ENV.BASE_URL || 'http://host.docker.internal:8000';
export const healthDuration = new Trend('health_duration', true);
export const healthWaiting = new Trend('health_waiting', true);

export function health(extraTags = {}) {
  const res = http.get(`${BASE_URL}/health`, { tags: { endpoint: 'health', ...extraTags } });
  healthDuration.add(res.timings.duration);
  healthWaiting.add(res.timings.waiting);
  recordErrors(res, 'health', extraTags);
  check(res, {
    'health 200': (r) => r.status === 200,
    'health status ok': (r) => { try { return r.json('status') === 'ok'; } catch (e) { return false; } },
  }, { endpoint: 'health' });
  return res;
}
