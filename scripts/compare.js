#!/usr/bin/env node
// Compare two summary.json files (previous vs current). Flags per endpoint:
//   p95 more than 10% higher, or achieved req/s more than 10% lower.
// Usage: node scripts/compare.js <previous/summary.json> <current/summary.json> [--auto]
// With one argument only (current), picks the newest older results/load-<same profile>-*/summary.json.
const fs = require('fs');
const path = require('path');
const LIMIT = 0.10;

const args = process.argv.slice(2);
if (args.length < 1) { console.error('usage: compare.js <previous> <current>  |  compare.js <current>'); process.exit(2); }
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
let prevPath, curPath;
if (args.length === 1) {
  curPath = args[0];
  const cur = read(curPath);
  const curDir = path.dirname(path.resolve(curPath));
  const root = path.dirname(curDir);
  const prefix = `${cur.test}-${cur.profile}-`;
  const older = fs.readdirSync(root).filter((d) => d.startsWith(prefix) && path.join(root, d) < curDir &&
    fs.existsSync(path.join(root, d, 'summary.json'))).sort();
  if (!older.length) { console.error(`No previous ${prefix}* run found in ${root}`); process.exit(2); }
  prevPath = path.join(root, older[older.length - 1], 'summary.json');
} else { [prevPath, curPath] = args; }

const prev = read(prevPath), cur = read(curPath);
console.log(`previous: ${prevPath}\ncurrent:  ${curPath}\nrule: flag p95 > +${LIMIT * 100}% or throughput < -${LIMIT * 100}%\n`);
let bad = 0;
for (const ep of Object.keys(cur.endpoints || {})) {
  const a = (prev.endpoints || {})[ep], b = cur.endpoints[ep];
  if (!a) { console.log(`${ep}: not in previous run, skipped`); continue; }
  const dp = (b.p95 - a.p95) / a.p95;
  const dt = (b.achieved_rps - a.achieved_rps) / a.achieved_rps;
  const fp = dp > LIMIT, ft = dt < -LIMIT;
  console.log(`${ep.padEnd(8)} p95 ${a.p95.toFixed(1)} -> ${b.p95.toFixed(1)} ms (${(dp * 100).toFixed(1)}%) ${fp ? 'WORSE' : 'ok'}` +
    ` | req/s ${a.achieved_rps.toFixed(2)} -> ${b.achieved_rps.toFixed(2)} (${(dt * 100).toFixed(1)}%) ${ft ? 'WORSE' : 'ok'}`);
  if (fp || ft) bad++;
}
if (prev.handoff_rate !== undefined && cur.handoff_rate !== undefined) {
  console.log(`handoff_rate ${(prev.handoff_rate * 100).toFixed(1)}% -> ${(cur.handoff_rate * 100).toFixed(1)}% (info)`);
}
console.log(bad ? `\nREGRESSION: ${bad} endpoint(s) worse than 10%` : '\nNo regression beyond 10%.');
process.exit(bad ? 1 : 0);
