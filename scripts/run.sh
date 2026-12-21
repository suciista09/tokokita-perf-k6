#!/usr/bin/env bash
# Run one test in Docker + record server stats on the host.
# Usage: PROFILE=baseline ENDPOINTS=chat,health DURATION=1m scripts/run.sh <smoke|load|campaign|browser|hybrid>
# Result folder: results/<test>-<profile>-<YYYYMMDD-HHMM>/ (report.html, summary.json, server-stats.csv)
set -u
TEST="${1:?usage: run.sh <smoke|load|campaign|browser|hybrid>}"
cd "$(dirname "$0")/.."
DEFAULT_PROFILE=baseline
[ "$TEST" = "campaign" ] && DEFAULT_PROFILE=campaign-example
PROFILE="${PROFILE:-$DEFAULT_PROFILE}"
[ -f "tests/$TEST.js" ] || { echo "no tests/$TEST.js" >&2; exit 1; }
RUN_DIR="results/${TEST}-${PROFILE}-$(date +%Y%m%d-%H%M)"
mkdir -p "$RUN_DIR"
IMAGE="grafana/k6:1.4.0"
case "$TEST" in browser|hybrid) IMAGE="grafana/k6:1.4.0-with-browser";; esac

ENVS=(-e "PROFILE=$PROFILE" -e "RUN_DIR=$RUN_DIR")
for v in ENDPOINTS DURATION BROWSER_DURATION SPIKE HOLD STEP RAMPDOWN STEP_MULT BASE_URL; do
  [ -n "${!v:-}" ] && ENVS+=(-e "$v=${!v}")
done

echo "Run folder: $RUN_DIR"
scripts/server-stats.sh "$RUN_DIR/server-stats.csv" &
STATS_PID=$!
sleep 1

docker run --rm -u root --add-host=host.docker.internal:host-gateway \
  -v "$PWD":/scripts -w /scripts "${ENVS[@]}" \
  -e K6_WEB_DASHBOARD=true -e K6_WEB_DASHBOARD_EXPORT="$RUN_DIR/report.html" \
  "$IMAGE" run "tests/$TEST.js"
CODE=$?

kill -TERM $STATS_PID 2>/dev/null; wait $STATS_PID 2>/dev/null
[ $CODE -eq 99 ] && echo "k6 exit 99: a threshold failed"
echo "Results: $RUN_DIR (exit $CODE)"
exit $CODE
