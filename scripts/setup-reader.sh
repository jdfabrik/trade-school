#!/usr/bin/env bash
# One-time setup of Trade School's screenshot reader on your Cloudflare account.
# Run it yourself, in your own terminal:   bash scripts/setup-reader.sh
# Your key is typed into Cloudflare's own hidden prompt and stored by Cloudflare
# as an encrypted secret. This script never sees, prints or saves it.
set -euo pipefail
cd "$(dirname "$0")/../reader"
export WRANGLER_HIDE_BANNER=true
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
rm -f .deployed-url   # only written back once the reader is proven ready

echo
echo "Step 1 of 3 — sign in to Cloudflare (a browser tab opens; a free account is fine)."
npx wrangler login

echo
echo "Step 2 of 3 — put the reader online."
echo "  (If Cloudflare asks to register a workers.dev subdomain, say yes.)"
# Output stays on your screen so wrangler can ask questions; the address is read
# from wrangler's own machine-readable record instead.
WRANGLER_OUTPUT_FILE_PATH="$work/deploy.ndjson" npx wrangler deploy
url="$(node -e '
  const lines = require("fs").readFileSync(process.argv[1], "utf8").split("\n").filter(Boolean);
  for (const l of lines) {
    const e = JSON.parse(l);
    if (e.type === "deploy" && Array.isArray(e.targets)) {
      const t = e.targets.find((u) => /^https:\/\/trade-school-reader\.[a-z0-9-]+\.workers\.dev$/.test(u));
      if (t) { console.log(t); process.exit(0); }
    }
  }' "$work/deploy.ndjson" 2>/dev/null || true)"
if [ -z "$url" ]; then
  echo
  echo "  Wrangler did not report the reader's address. It is printed above,"
  read -r -p "  ending in .workers.dev — paste it here: " url
fi
case "$url" in
  https://trade-school-reader.*.workers.dev) ;;
  *) echo "  That is not the reader's address. Nothing was changed on the site."; exit 1 ;;
esac

echo
echo "Step 3 of 3 — paste your Anthropic API key when asked (hidden as you paste)."
npx wrangler secret put ANTHROPIC_API_KEY

echo
echo "Checking the reader is ready (this costs nothing: no image is read)…"
origin="https://jdfabrik.github.io"
answer=""
for attempt in $(seq 1 12); do
  # /status checks the key with Anthropic (a free call) and that the daily cap
  # answers. Only {"ready":true} switches the site over.
  answer="$(curl -s --max-time 20 "$url/status" -H "Origin: $origin" || true)"
  if [ "$answer" = '{"ready":true}' ]; then
    echo "$url" > .deployed-url
    echo "  Ready at $url"
    echo
    echo "Done. Tell Claude 'the reader is set up' and it will switch the site over and check it."
    exit 0
  fi
  sleep 5
done
echo "  The reader is not ready, so the site has not been switched over."
echo "  It said: ${answer:-no answer}"
exit 1
