// Shared metrics: error counters by status class and per-endpoint waiting time.
import { Counter, Trend } from 'k6/metrics';

// Counter tagged {endpoint, class}; class = 4xx | 429 | 5xx | timeout
export const errorsByClass = new Counter('errors_by_class');

export function classify(res) {
  if (res.status === 0 || res.error_code === 1050) return 'timeout';
  if (res.status === 429) return '429';
  if (res.status >= 500) return '5xx';
  if (res.status >= 400) return '4xx';
  return null;
}

export function recordErrors(res, endpoint, extraTags = {}) {
  const cls = classify(res);
  if (cls) errorsByClass.add(1, { endpoint, class: cls, ...extraTags });
}

export function makeWaitingTrend(name) {
  return new Trend(name, true);
}
