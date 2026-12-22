#!/usr/bin/env bash
# Builds a fixture app under every basePath / trailingSlash combination, then checks that:
#   1. the sitemap lists exactly the pages in expected.txt (no @slot or (.)intercept segments), and
#   2. every <loc> answers 200 from `next start` directly, with no redirect.
# Usage: scripts/e2e-routing.sh <next-version> <edge-app|i18n-app>
set -euo pipefail
VERSION="${1:?next version}"
APP="${2:?fixture name}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$(mktemp -d)"
cp -r "$ROOT/test/e2e/$APP/." "$WORK/"
TARBALL="$(cd "$ROOT" && npm pack --silent --pack-destination "$WORK" | tail -1)"
cd "$WORK"
cat > package.json <<JSON
{ "name": "e2e-routing", "private": true,
  "dependencies": { "next": "$VERSION", "react": "^19", "react-dom": "^19", "next-auto-sitemap": "file:./$TARBALL" },
  "devDependencies": { "typescript": "^5", "@types/react": "^19", "@types/node": "^22" } }
JSON
npm install --no-audit --no-fund --legacy-peer-deps --silent

SITE=https://example.com
PORT="${E2E_PORT:-3124}"
FAILED=0
for BASE in "" "/base"; do
  for SLASH in 0 1; do
    LABEL="next@$VERSION $APP basePath='${BASE}' trailingSlash=$SLASH"
    rm -rf .next
    E2E_BASE_PATH="$BASE" E2E_TRAILING_SLASH="$SLASH" npx next build > build.log 2>&1 || { cat build.log; exit 1; }
    SITE_URL="$SITE" npx next-auto-sitemap --dry-run --quiet 2>/dev/null | grep '^https://' | sort > urls.txt

    # 1. The page list, with siteUrl, basePath and the trailing slash taken off
    sed -e "s#^$SITE$BASE##" -e 's#/$##' -e 's#^$#/#' urls.txt | sort > paths.txt
    if ! diff -u expected.txt paths.txt; then echo "✗ $LABEL: wrong pages"; FAILED=1; fi

    # 2. Every URL is the canonical one: 200 straight away, no 307/308
    E2E_BASE_PATH="$BASE" E2E_TRAILING_SLASH="$SLASH" setsid ./node_modules/.bin/next start -p "$PORT" > start.log 2>&1 &
    SERVER=$!
    for _ in $(seq 1 60); do grep -q "Ready" start.log && break; sleep 1; done
    while read -r URL; do
      LOCAL="http://localhost:$PORT${URL#$SITE}"
      CODE="$(curl -s -o /dev/null -w '%{http_code}' "$LOCAL" || true)"
      if [ "$CODE" != "200" ]; then
        echo "✗ $LABEL: $URL answered $CODE $(curl -s -o /dev/null -w '%{redirect_url}' "$LOCAL")"
        FAILED=1
      fi
    done < urls.txt
    # next start spawns a child server, so stop the whole process group and wait for the port to free up
    kill -- -"$SERVER" 2>/dev/null || true; wait "$SERVER" 2>/dev/null || true
    for _ in $(seq 1 30); do curl -s -o /dev/null "http://localhost:$PORT/" || break; sleep 1; done
    echo "• $LABEL: $(wc -l < urls.txt) URLs checked"
  done
done
[ "$FAILED" = 0 ] && echo "✓ next@$VERSION $APP: every sitemap URL is a real page that answers 200 with no redirect"
exit "$FAILED"
