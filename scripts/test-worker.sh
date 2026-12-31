#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
work="$(mktemp -d)"
workers=()
cleanup() {
  local owner
  for owner in "${workers[@]}"; do kill "$owner" 2>/dev/null || true; done
  for owner in "${workers[@]}"; do wait "$owner" 2>/dev/null || true; done
  rm -rf "$work"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

pnpm build
start() {
  local port="$1" name="$2"
  shift 2
  RODA_SKIP_BUILD=true RODA_PORT="$port" node scripts/local-worker.mjs "$@" > "$work/$name.log" 2>&1 &
  workers+=("$!")
  for attempt in {1..120}; do
    if curl -fsS "http://127.0.0.1:$port/api/health" >/dev/null 2>&1; then return; fi
    if ! kill -0 "$!" 2>/dev/null; then break; fi
    sleep 0.25
  done
  cat "$work/$name.log" >&2
  exit 1
}

stop_workers() {
  local owner
  for owner in "${workers[@]}"; do kill "$owner" 2>/dev/null || true; done
  for owner in "${workers[@]}"; do wait "$owner" 2>/dev/null || true; done
  workers=()
}

start 18764 fresh
node apps/worker/test/fresh.mjs
stop_workers

mkdir "$work/baseline-state"
RODA_LOCAL_STATE="$work/baseline-state" start 18764 provider --provider-tests
start 18765 no-provider
node --test apps/worker/test/password-budget.spec.mjs
stop_workers

export RODA_TEST_PRODUCTION=true
start 18764 auth --provider-tests
node apps/worker/test/auth.mjs
stop_workers

mkdir "$work/public-state"
RODA_LOCAL_STATE="$work/public-state" start 18764 public --provider-tests
RODA_LOCAL_STATE="$work/public-state" node apps/worker/test/public.mjs
stop_workers
RODA_LOCAL_STATE="$work/public-state" RODA_SEED_FIXTURES=false start 18764 reopen --provider-tests
node apps/worker/test/reopen.mjs
stop_workers
node apps/worker/test/persistence.mjs "$work/baseline-state" "$work/public-state"

start 18764 recovery --provider-tests
node --test apps/worker/test/review-corrections.mjs
node apps/worker/test/browser.mjs
