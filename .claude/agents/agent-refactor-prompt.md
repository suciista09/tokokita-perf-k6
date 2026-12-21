Use the k6-performance-tester agent to refactor this project. Show me the plan first and wait for my OK.

## Use cases
1. Load (regression): after a migration or framework upgrade, check the new version meets today's capacity.
   Only the affected endpoints. Constant arrival at the baseline rates. Compare with the last baseline run.
2. Campaign: check we're ready for the business forecast. Spike to the forecast, hold it, then step to 1.5x
   to find the breaking point. All campaign endpoints, or rerun only the failed ones.

## Structure
- lib/endpoints/: one file per endpoint (health.js, chat.js). Each has the request, an endpoint tag, checks
  and its own Trend metric (health_duration, chat_duration).
- profiles/baseline.json and profiles/campaign-example.json: rate + SLO (p95, p99) per endpoint.
- tests/smoke.js (1 VU, few iterations), tests/load.js, tests/campaign.js, tests/browser.js.
  Build scenarios and thresholds in a loop from the profile.
- Select with env vars: -e PROFILE=baseline -e ENDPOINTS=chat,health
- Keep the Docker run commands and the HTML report (results/<test>-<profile>-<date>/).

## Metrics to add (currently missing)
Endpoint (RED):
- Throughput: record achieved req/s per endpoint and print it in the summary (http_reqs{endpoint:x}).
- Waiting time: http_req_waiting per endpoint (server time + queueing), shown next to duration.
- Error breakdown: a Counter per status class (4xx, 429, 5xx, timeout) tagged by endpoint, not only http_req_failed.
- Bot behaviour: keep a handoff_rate Rate metric (needs_human true) so we can see behaviour does not change under load.
- Breaking point (campaign): log the arrival rate at which the first threshold fails or errors start.
- Baseline comparison: handleSummary() writes summary.json per run, plus a small compare script that flags
  p95 or throughput more than 10% worse than the previous baseline run.

Browser (client):
- Add thresholds for INP (p75 < 200 ms), FCP (p75 < 1800 ms) and TTFB (p75 < 800 ms), besides LCP and CLS.
- Run long enough for the HTML report (constant-vus, 1 VU, 1m).
- Hybrid run: a scenario or compose service that runs load + browser together, to compare ux_time_to_reply
  with and without load.

Server (USE):
- k6 does not measure the server. Add a script that records `docker stats` (CPU %, memory) for the app
  container to results/<run>/server-stats.csv during each run, and print the max CPU and memory at the end.
- In the README, note that on staging these come from Grafana or APM, and that thread pool saturation
  (FastAPI sync pool, ~40 threads) is the known bottleneck to watch.

## Rules
- Target http://host.docker.internal:8000 with the bot started as FAKE_BOT=1. Never load-test the real Claude API.
- After my OK: make the changes, run smoke, then a 1-minute load run, and update the README
  (how to run each use case and how to read the results).
