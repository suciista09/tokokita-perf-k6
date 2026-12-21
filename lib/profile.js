// Reads profiles/<PROFILE>.json, filters by ENDPOINTS, and builds scenarios + thresholds in a loop.
// Env: PROFILE (default baseline), ENDPOINTS (csv, default all in profile), DURATION (load),
//      SPIKE / HOLD / STEP / RAMPDOWN (campaign), STEP_MULT (campaign).

export const PROFILE_NAME = __ENV.PROFILE || 'baseline';
export const profile = JSON.parse(open(`../profiles/${PROFILE_NAME}.json`));

export const SUMMARY_STATS = ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'];
export const ERROR_CLASSES = ['4xx', '429', '5xx', 'timeout'];

export function selectedEndpoints() {
  const all = Object.keys(profile.endpoints);
  if (!__ENV.ENDPOINTS) return all;
  const wanted = __ENV.ENDPOINTS.split(',').map((s) => s.trim()).filter(Boolean);
  const unknown = wanted.filter((e) => !all.includes(e));
  if (unknown.length) throw new Error(`Unknown endpoint(s) ${unknown} for profile ${PROFILE_NAME}. Known: ${all}`);
  return wanted;
}

export function toSeconds(d) {
  const m = /^(\d+)(s|m|h)$/.exec(d);
  if (!m) throw new Error(`Bad duration: ${d}`);
  return Number(m[1]) * { s: 1, m: 60, h: 3600 }[m[2]];
}

function vus(rate) {
  return { preAllocatedVUs: Math.max(10, Math.ceil(rate * 2)), maxVUs: Math.max(50, Math.ceil(rate * 10)) };
}

// Thresholds that exist only so k6 keeps the sub-metric in the summary (always pass).
function visibility(tagExpr) {
  const t = {};
  t[`http_reqs{${tagExpr}}`] = ['count>=0'];
  t[`http_req_waiting{${tagExpr}}`] = ['max>=0'];
  t[`http_req_failed{${tagExpr}}`] = ['rate>=0'];
  return t;
}

function errorVisibility(ep, step) {
  const t = {};
  const st = step ? `,step:${step}` : '';
  for (const c of ERROR_CLASSES) t[`errors_by_class{endpoint:${ep},class:${c}${st}}`] = ['count>=0'];
  return t;
}

const COMMON = {
  checks: ['rate>0.99'],
  http_req_failed: ['rate<0.01'],
  dropped_iterations: ['count==0'],
};

// LOAD: constant arrival rate per endpoint at the profile rate.
export function loadOptions() {
  const duration = __ENV.DURATION || '2m';
  const scenarios = {};
  const thresholds = { ...COMMON };
  for (const ep of selectedEndpoints()) {
    const e = profile.endpoints[ep];
    scenarios[ep] = { executor: 'constant-arrival-rate', rate: e.rate, timeUnit: '1s',
      duration, exec: ep, ...vus(e.rate) };
    thresholds[`http_req_duration{endpoint:${ep}}`] = [`p(95)<${e.p95}`, `p(99)<${e.p99}`];
    Object.assign(thresholds, visibility(`endpoint:${ep}`), errorVisibility(ep));
  }
  return { scenarios, thresholds, summaryTrendStats: SUMMARY_STATS };
}

// CAMPAIGN phases: spike (ramp to forecast) -> hold (forecast) -> step (forecast x mult) -> down.
export function campaignPhases() {
  const spike = __ENV.SPIKE || profile.spike || '30s';
  const hold = __ENV.HOLD || profile.hold || '5m';
  const step = __ENV.STEP || profile.step || '3m';
  const down = __ENV.RAMPDOWN || profile.rampDown || '30s';
  const mult = Number(__ENV.STEP_MULT || profile.stepMultiplier || 1.5);
  const s = toSeconds;
  return [
    { name: 'spike', duration: spike, start: 0, mult: 1 },
    { name: 'hold', duration: hold, start: s(spike), mult: 1 },
    { name: 'step', duration: step, start: s(spike) + s(hold), mult },
    { name: 'down', duration: down, start: s(spike) + s(hold) + s(step), mult },
  ];
}

export function campaignOptions() {
  const phases = campaignPhases();
  const scenarios = {};
  const thresholds = { checks: COMMON.checks, dropped_iterations: COMMON.dropped_iterations };
  for (const ep of selectedEndpoints()) {
    const e = profile.endpoints[ep];
    for (const p of phases) {
      const rate = Math.round(e.rate * p.mult);
      const name = `${ep}_${p.name}`;
      const base = { exec: ep, startTime: `${p.start}s`, timeUnit: '1s', tags: { step: p.name }, ...vus(e.rate * 1.5) };
      if (p.name === 'spike') {
        scenarios[name] = { ...base, executor: 'ramping-arrival-rate', startRate: 1,
          stages: [{ target: rate, duration: p.duration }] };
      } else if (p.name === 'down') {
        scenarios[name] = { ...base, executor: 'ramping-arrival-rate', startRate: rate,
          stages: [{ target: 0, duration: p.duration }] };
      } else {
        scenarios[name] = { ...base, executor: 'constant-arrival-rate', rate, duration: p.duration };
      }
      // SLO thresholds on the steady phases; spike and ramp-down are informational.
      if (p.name === 'hold' || p.name === 'step') {
        const tag = `endpoint:${ep},step:${p.name}`;
        thresholds[`http_req_duration{${tag}}`] = [`p(95)<${e.p95}`, `p(99)<${e.p99}`];
        thresholds[`http_req_failed{${tag}}`] = ['rate<0.01'];
      }
      Object.assign(thresholds, visibility(`endpoint:${ep},step:${p.name}`), errorVisibility(ep, p.name));
      if (p.name === 'spike' || p.name === 'down') {
        thresholds[`http_req_duration{endpoint:${ep},step:${p.name}}`] = ['max>=0']; // informational, always passes
      }
    }
  }
  return { scenarios, thresholds, summaryTrendStats: SUMMARY_STATS };
}

// SMOKE: 1 VU, 3 iterations.
export function smokeOptions() {
  return {
    scenarios: { smoke: { executor: 'per-vu-iterations', vus: 1, iterations: 3, maxDuration: '1m' } },
    thresholds: { checks: ['rate==1.0'], http_req_failed: ['rate==0'] },
    summaryTrendStats: SUMMARY_STATS,
  };
}
