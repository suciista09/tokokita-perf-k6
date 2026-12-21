#!/usr/bin/env bash
# Samples app CPU % and memory every 1s into <csv>; prints max CPU and memory when stopped (SIGTERM/INT).
# APP_TARGET=process (default): ps on the uvicorn process(es) (macOS ps/pgrep).
# APP_TARGET=docker APP_CONTAINER=<name>: docker stats --no-stream.
# APP_TARGET=none: skip (on staging/prod use Grafana / APM / CloudWatch).
# Usage: scripts/server-stats.sh <out.csv>
OUT="${1:?usage: server-stats.sh <out.csv>}"
TARGET="${APP_TARGET:-process}"
PATTERN="${APP_PROCESS_PATTERN:-uvicorn}"

if [ "$TARGET" = "none" ]; then
  echo "server stats: skipped (APP_TARGET=none). On staging/prod take CPU/memory from Grafana/APM/CloudWatch."
  exit 0
fi
if [ "$TARGET" = "docker" ] && [ -z "$APP_CONTAINER" ]; then
  echo "server stats: APP_TARGET=docker needs APP_CONTAINER=<name>" >&2; exit 1
fi

echo "timestamp,cpu_pct,mem_mb" > "$OUT"

report() {
  awk -F, 'NR>1 { if ($2>mc) mc=$2; if ($3>mm) mm=$3; n++ }
    END { if (n) printf "server stats (%s): %d samples, max CPU %.1f %%, max memory %.1f MB -> '"$OUT"'\n", "'"$TARGET"'", n, mc, mm;
          else print "server stats: no samples collected (is the app running? pattern: '"$PATTERN"')" }' "$OUT"
  exit 0
}
trap report TERM INT

sample_process() {
  local pids
  pids=$(pgrep -f "$PATTERN" | paste -sd, -)
  [ -z "$pids" ] && return
  # sum CPU % and RSS (KB) over matching processes (uv wrapper + python worker)
  ps -o %cpu=,rss= -p "$pids" 2>/dev/null | awk -v ts="$(date +%H:%M:%S)" '{c+=$1; m+=$2} END { if (NR) printf "%s,%.1f,%.1f\n", ts, c, m/1024 }'
}

sample_docker() {
  docker stats --no-stream --format '{{.CPUPerc}},{{.MemUsage}}' "$APP_CONTAINER" 2>/dev/null |
    awk -F, -v ts="$(date +%H:%M:%S)" '{ gsub("%","",$1); split($2, a, " / "); v=a[1];
      if (v ~ /GiB/) { sub("GiB","",v); v=v*1024 } else if (v ~ /MiB/) { sub("MiB","",v) } else if (v ~ /KiB/) { sub("KiB","",v); v=v/1024 }
      printf "%s,%s,%.1f\n", ts, $1, v }'
}

while true; do
  if [ "$TARGET" = "docker" ]; then sample_docker >> "$OUT"; else sample_process >> "$OUT"; fi
  sleep 1 & wait $!
done
