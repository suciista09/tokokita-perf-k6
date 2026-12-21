# tokokita-perf-k6

k6 performance tests for the support bot API (`GET /health`, `POST /chat`). k6 runs in Docker, the app runs on the host.

**Safety:** target only `http://host.docker.internal:8000` with the bot started as `FAKE_BOT=1`. Never load-test the real Claude API (cost, rate limits, and you would measure the vendor).

## Layout
```
lib/endpoints/health.js, chat.js   one file per endpoint: request, tag, checks, own Trend (health_duration, chat_duration)
lib/profile.js                     reads the profile, builds scenarios + thresholds in a loop
lib/metrics.js, summary.js         error counters by class; handleSummary (table + summary.json)
lib/browser.js                     shared browser flow
profiles/baseline.json             rate + SLO (p95, p99) per endpoint (today's capacity)
profiles/campaign-example.json     PLACEHOLDER forecast: health 60/s, chat 10/s (no real numbers yet)
tests/smoke|load|campaign|browser|hybrid.js
scripts/run.sh                     docker run + result folder + server stats
scripts/server-stats.sh            CPU / memory recorder (host side)
scripts/compare.js                 compare two summary.json (10% rule)
results/<test>-<profile>-<date>/   report.html, summary.json, server-stats.csv
```

## Run (always smoke first)
Start the app with `FAKE_BOT=1` listening on `0.0.0.0`, then:
```bash
scripts/run.sh smoke                                     # 1 VU, 3 iterations
DURATION=1m scripts/run.sh load                          # all endpoints, baseline rates
```
`run.sh` wraps this (shown for the load test):
```bash
docker run --rm -u root --add-host=host.docker.internal:host-gateway \
  -v "$PWD":/scripts -w /scripts \
  -e PROFILE=baseline -e ENDPOINTS=chat,health -e RUN_DIR=results/load-baseline-<date> \
  -e K6_WEB_DASHBOARD=true -e K6_WEB_DASHBOARD_EXPORT=results/load-baseline-<date>/report.html \
  grafana/k6:1.4.0 run tests/load.js
```
Browser and hybrid use `grafana/k6:1.4.0-with-browser`. Exit code 99 = a threshold failed. HTML reports are skipped for runs under about 1 minute (smoke has none).

### Env vars
| Var | Meaning | Default |
|---|---|---|
| `PROFILE` | file in `profiles/` | `baseline` (`campaign-example` for campaign) |
| `ENDPOINTS` | csv of endpoints to test | all in profile |
| `DURATION` | load / hybrid duration | `2m` load, `1m` hybrid |
| `SPIKE`, `HOLD`, `STEP`, `RAMPDOWN`, `STEP_MULT` | campaign phases | `30s`, `5m`, `3m`, `30s`, `1.5` |
| `BROWSER_DURATION` | browser test | `1m` |
| `BASE_URL` | target | `http://host.docker.internal:8000` |
| `APP_TARGET`, `APP_CONTAINER` | server stats mode (below) | `process` |

## Use case 1: load regression (after migration / upgrade)
Only the affected endpoints, at the baseline rates, then compare with the last baseline run.
```bash
ENDPOINTS=chat scripts/run.sh load
node scripts/compare.js results/load-baseline-<new>/summary.json     # vs newest older load-baseline run
node scripts/compare.js <previous>/summary.json <current>/summary.json   # or pick both
```
`compare.js` exits 1 if p95 is more than 10% higher or throughput more than 10% lower, per endpoint.

## Use case 2: campaign
Spike to the forecast, hold, step to 1.5x. Every phase is tagged `step` (spike, hold, step, down), so the summary has one row per step and a "BREAKING POINT" line: the first step with an SLO failure or any error. It does not stop at the first failed threshold.
```bash
scripts/run.sh campaign                        # all endpoints, campaign-example (needs OK: runs ~9 min, health up to 90 req/s)
ENDPOINTS=chat scripts/run.sh campaign         # rerun only the failed endpoint(s)
SPIKE=10s HOLD=30s STEP=30s PROFILE=baseline scripts/run.sh campaign   # short first run
```
The forecast numbers in `campaign-example.json` are placeholders. Copy the file and put the real forecast in. Spike and down rows are ramps, so their "got/s" is an average and they have no SLO (informational).

## Browser and hybrid
```bash
scripts/run.sh browser                         # 1 VU, 1m: LCP, FCP, CLS, TTFB, INP + ux_time_to_reply
DURATION=1m scripts/run.sh hybrid              # load + browser at the same time
```
Compare `ux_time_to_reply` in the hybrid run with the browser-only run: the difference is what load does to the user.
Thresholds (p75): LCP < 2500, FCP < 1800, CLS < 0.1, TTFB < 800, INP < 200 ms; `ux_time_to_reply` p95 < 8000 ms.

## How to read the results (in this order)
1. Thresholds: any failed? ("THRESHOLDS FAILED" list, exit code 99). This is the pass/fail answer.
2. `checks`: were responses correct (status, non-empty answer, boolean `needs_human`)?
3. Errors: `fail%` and the 4xx / 429 / 5xx / timeout counts per endpoint (`errors_by_class`). 429 = rate limit, 5xx = server, timeout = no response.
4. Duration p95 and p99 per endpoint, never only the average. Next to it, `wait p95` (`http_req_waiting` = server time + queueing). If waiting is almost all of the duration, the time is spent in the server or its queue.
5. Throughput: `got/s` vs `plan/s`, and `dropped_iterations`. Throughput that stops rising while load rises is the capacity limit. 0% errors does not mean healthy: queuing shows first as rising latency and dropped iterations.
6. `handoff_rate` (share of `needs_human: true`): it should not change under load. With `FAKE_BOT=1` it is a fake reply, so it is only a sanity check and varies between runs (0% to 7% with about 60 requests).
7. Over time: open `report.html`, find the rate where latency started to climb and whether it recovered.
8. Server: `server-stats.csv` and the "max CPU / memory" line printed at the end of the run.

## Server stats (USE): three modes
k6 does not measure the server. `scripts/server-stats.sh` runs on the host next to k6 (the k6 container cannot see your processes or Docker) and writes `server-stats.csv` (timestamp, cpu_pct, mem_mb, 1 sample per second), then prints the max CPU and memory.

| Mode | Use when | How |
|---|---|---|
| `APP_TARGET=process` (default) | app runs directly on your Mac | `pgrep -f uvicorn` + `ps` (CPU % and RSS summed over the matching processes, macOS flags). Override the match with `APP_PROCESS_PATTERN`. |
| `APP_TARGET=docker APP_CONTAINER=<name>` | app runs in a container | `docker stats --no-stream <name>` |
| `APP_TARGET=none` | staging / prod | skipped: take CPU and memory from monitoring (Grafana, APM, CloudWatch) |

CPU % from `ps` and `docker stats` can be above 100% on multi-core (100% = one core). Known bottleneck to watch: FastAPI sync endpoints run in a thread pool of about 40 threads. When all threads are busy, requests queue: `wait p95` and `dropped_iterations` rise before errors appear. On staging, watch thread pool saturation (and CPU/memory) in Grafana/APM.

## Notes
- Thresholds in profiles: health p95 100 / p99 200 ms (p99 is an assumption), chat p95 5000 / p99 8000 ms (from the original scripts).
- `data/messages.json` is rebuilt with `python3 data/make_message.py <golden.jsonl>`.
