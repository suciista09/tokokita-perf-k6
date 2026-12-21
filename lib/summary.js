// handleSummary helper: prints per-endpoint throughput / duration / waiting / errors,
// campaign per-step table with breaking point, and writes summary.json into RUN_DIR.
import { profile, PROFILE_NAME, selectedEndpoints, campaignPhases, toSeconds, ERROR_CLASSES } from './profile.js';

const num = (v, d = 0) => (v === undefined || v === null || Number.isNaN(v) ? '-' : Number(v).toFixed(d));
const pad = (s, n) => String(s).padEnd(n);

function vals(data, name) {
  const m = data.metrics[name];
  return m ? m.values : undefined;
}

function failedThresholds(data, name) {
  const m = data.metrics[name];
  if (!m || !m.thresholds) return [];
  return Object.entries(m.thresholds)
    .filter(([, r]) => (typeof r === 'object' ? !r.ok : r === true)) // old format: true = failed
    .map(([expr]) => `${name} ${expr}`);
}

function allFailed(data) {
  return Object.keys(data.metrics).flatMap((n) => failedThresholds(data, n));
}

function errorCounts(data, ep, step) {
  const out = {};
  for (const c of ERROR_CLASSES) {
    const st = step ? `,step:${step}` : '';
    const v = vals(data, `errors_by_class{endpoint:${ep},class:${c}${st}}`);
    out[c] = v ? v.count : 0;
  }
  return out;
}

function endpointStats(data, ep, seconds, step) {
  const tag = step ? `endpoint:${ep},step:${step}` : `endpoint:${ep}`;
  const dur = vals(data, `http_req_duration{${tag}}`) || {};
  const wait = vals(data, `http_req_waiting{${tag}}`) || {};
  const reqs = vals(data, `http_reqs{${tag}}`) || { count: 0 };
  const failed = vals(data, `http_req_failed{${tag}}`);
  return {
    count: reqs.count,
    achieved_rps: seconds ? reqs.count / seconds : null,
    p95: dur['p(95)'], p99: dur['p(99)'], avg: dur.avg,
    wait_p95: wait['p(95)'], wait_p99: wait['p(99)'],
    failed_rate: failed ? failed.rate : undefined,
    errors: errorCounts(data, ep, step),
  };
}

export function buildSummary(data, test) {
  // load/hybrid: use the configured arrival duration (not total run time incl. graceful stop)
  const configured = test === 'load' || test === 'hybrid' ? toSeconds(__ENV.DURATION || (test === 'hybrid' ? '1m' : '2m')) : null;
  const seconds = configured || data.state.testRunDurationMs / 1000;
  const dir = __ENV.RUN_DIR || 'results';
  const lines = [];
  const out = { test, profile: PROFILE_NAME, date: new Date().toISOString(), duration_s: seconds,
    endpoints: {}, thresholds_failed: allFailed(data) };

  lines.push(`\n=== ${test} | profile=${PROFILE_NAME} | ${num(seconds, 1)}s ===`);

  const isCampaign = test === 'campaign';
  const eps = test === 'hybrid' || test === 'load' || test === 'campaign' ? selectedEndpoints() : [];

  if (isCampaign) {
    const phases = campaignPhases();
    for (const ep of eps) {
      const planned = profile.endpoints[ep];
      out.endpoints[ep] = { slo: { p95: planned.p95, p99: planned.p99 }, steps: {} };
      lines.push(`\n[${ep}] per step (SLO p95<${planned.p95} p99<${planned.p99} ms)`);
      lines.push(pad('step', 7) + pad('plan/s', 8) + pad('got/s', 8) + pad('p95', 8) + pad('p99', 8) +
        pad('wait95', 8) + pad('fail%', 8) + pad('errors(4xx/429/5xx/to)', 24) + 'SLO');
      let breaking = null;
      for (const p of phases) {
        const sec = toSeconds(p.duration);
        const st = endpointStats(data, ep, sec, p.name);
        const fails = failedThresholds(data, `http_req_duration{endpoint:${ep},step:${p.name}}`)
          .concat(failedThresholds(data, `http_req_failed{endpoint:${ep},step:${p.name}}`));
        const errTotal = Object.values(st.errors).reduce((a, b) => a + b, 0);
        const plan = Math.round(planned.rate * p.mult);
        const slo = fails.length ? 'FAIL' : 'ok';
        const e = st.errors;
        lines.push(pad(p.name, 7) + pad(plan, 8) + pad(num(st.achieved_rps, 1), 8) + pad(num(st.p95), 8) +
          pad(num(st.p99), 8) + pad(num(st.wait_p95), 8) + pad(num((st.failed_rate || 0) * 100, 2), 8) +
          pad(`${e['4xx']}/${e['429']}/${e['5xx']}/${e.timeout}`, 24) + slo);
        out.endpoints[ep].steps[p.name] = { planned_rps: plan, ...st, slo_ok: !fails.length, failed: fails };
        if (!breaking && (fails.length || errTotal > 0 || (st.failed_rate || 0) > 0)) {
          breaking = { step: p.name, planned_rps: plan, reason: fails.length ? fails.join('; ') : `errors=${errTotal}` };
        }
      }
      out.endpoints[ep].breaking_point = breaking;
      lines.push(breaking
        ? `BREAKING POINT [${ep}]: first trouble in step "${breaking.step}" at ~${breaking.planned_rps} req/s (${breaking.reason})`
        : `BREAKING POINT [${ep}]: not reached (all steps clean, up to ${Math.round(planned.rate * phases[2].mult)} req/s)`);
    }
  } else if (eps.length) {
    lines.push(pad('endpoint', 10) + pad('plan/s', 8) + pad('got/s', 8) + pad('count', 8) + pad('p95', 8) +
      pad('p99', 8) + pad('wait p95', 10) + pad('fail%', 8) + 'errors(4xx/429/5xx/timeout)');
    for (const ep of eps) {
      const st = endpointStats(data, ep, seconds);
      out.endpoints[ep] = { planned_rps: profile.endpoints[ep].rate, slo: { p95: profile.endpoints[ep].p95, p99: profile.endpoints[ep].p99 }, ...st };
      const e = st.errors;
      lines.push(pad(ep, 10) + pad(profile.endpoints[ep].rate, 8) + pad(num(st.achieved_rps, 2), 8) + pad(st.count, 8) +
        pad(num(st.p95), 8) + pad(num(st.p99), 8) + pad(num(st.wait_p95), 10) +
        pad(num((st.failed_rate || 0) * 100, 2), 8) + `${e['4xx']}/${e['429']}/${e['5xx']}/${e.timeout}`);
    }
    lines.push('(ms for p95/p99/wait; wait = http_req_waiting = server time + queueing)');
  }

  const ho = vals(data, 'handoff_rate');
  if (ho) { out.handoff_rate = ho.rate; lines.push(`\nhandoff_rate (needs_human=true): ${num(ho.rate * 100, 1)}%`); }
  const ck = vals(data, 'checks');
  if (ck) { out.checks_rate = ck.rate; lines.push(`checks: ${num(ck.rate * 100, 2)}%`); }
  const dr = vals(data, 'dropped_iterations');
  out.dropped_iterations = dr ? dr.count : 0;
  lines.push(`dropped_iterations: ${out.dropped_iterations}`);

  // Browser metrics, when present
  const br = {};
  for (const n of ['ux_time_to_reply', 'browser_web_vital_lcp', 'browser_web_vital_fcp', 'browser_web_vital_ttfb',
    'browser_web_vital_inp', 'browser_web_vital_cls']) {
    const v = vals(data, n);
    if (v) br[n] = { p75: v['p(75)'], p95: v['p(95)'], med: v.med, count: v.count };
  }
  if (Object.keys(br).length) {
    out.browser = br;
    lines.push('\nbrowser (ms, CLS unitless):');
    for (const [n, v] of Object.entries(br)) lines.push(`  ${pad(n, 24)} med=${num(v.med, 2)} p75=${num(v.p75, 2)} p95=${num(v.p95, 2)}`);
  }

  lines.push(out.thresholds_failed.length
    ? `\nTHRESHOLDS FAILED (${out.thresholds_failed.length}):\n  ` + out.thresholds_failed.join('\n  ')
    : '\nAll thresholds passed.');
  lines.push(`\nsummary.json -> ${dir}/summary.json\n`);

  return { stdout: lines.join('\n'), [`${dir}/summary.json`]: JSON.stringify(out, null, 2) };
}
