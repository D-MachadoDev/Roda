#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
script_dir="$PWD/scripts/demo-preview"
config="$script_dir/wrangler.jsonc"
state="${RODA_DEMO_STATE:-$PWD/.wrangler/demo-preview}"
port="${RODA_DEMO_PORT:-5178}"
export WRANGLER_SEND_METRICS=false CLOUDFLARE_CF_FETCH_ENABLED=false
export CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV=false CLOUDFLARE_INCLUDE_PROCESS_ENV=false
export X_LOCAL_EXPLORER=false X_LOCAL_OBSERVABILITY=false WRANGLER_WRITE_LOGS=false
umask 077

node_modules/.bin/tsc -p packages/shared/tsconfig.build.json
(cd apps/web && node_modules/.bin/vite build --mode demo-preview)
mkdir -p "$state"
chmod 700 "$state"
base64 -d "$script_dir/brake-disc.png.base64" > "$state/brake-disc.png"
wrangler d1 migrations apply DB --config "$config" --local --persist-to "$state"
wrangler r2 object put roda-demo-preview-photos/private/00000000-0000-4000-8000-000000000003 \
  --config "$config" --local --persist-to "$state" --file "$state/brake-disc.png" --content-type image/png
wrangler d1 execute DB --config "$config" --local --persist-to "$state" --file "$script_dir/seed.sql"
wrangler d1 execute DB --config "$config" --local --persist-to "$state" --file "$script_dir/mailbox.sql"
printf 'Roda demo: http://localhost:%s\n' "$port"
exec wrangler dev --config "$config" --local --persist-to "$state" --ip 127.0.0.1 \
  --port "$port" --log-level warn --inspector-port 0 --show-interactive-dev-session=false --env-file /dev/null --var "PUBLIC_APP_URL:http://localhost:$port" --var ENABLE_DEMO_LOGIN:true
