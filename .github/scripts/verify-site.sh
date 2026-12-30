#!/usr/bin/env bash
set -euo pipefail

budget=${SITE_VERIFY_TIMEOUT:-0}
if [[ $# -eq 0 || ! "$budget" =~ ^(0|[1-9][0-9]*)$ ]]; then
  echo "Usage: SITE_VERIFY_TIMEOUT=SECONDS bash verify-site.sh URL [URL ...]" >&2
  exit 2
fi

cd apps/site/dist
files=(
  index.html zh/index.html docs/index.html zh/docs/index.html
  looms.html zh/looms.html docs/guide/quick-start.html zh/docs/guide/quick-start.html
  cases.html zh/cases.html cases/*.html zh/cases/*.html
  static/css/*.css static/js/*.js static/search_index.{en,zh}.*.json
  SKILL.md skills/loom-develop/references/*.md
  skills/loom-develop.tar.gz .well-known/agent-skills/index.json
)
for file in "${files[@]}"; do
  if [[ ! -s "$file" ]]; then
    echo "Missing or empty site artifact: $file" >&2
    exit 1
  fi
done

body=$(mktemp)
trap 'rm -f "$body"' EXIT
deadline=$((SECONDS + budget))
verify() {
  local origin file path url limit response
  for origin in "$@"; do
    for file in "${files[@]}"; do
      path="/${file}"
      if [[ "$path" == */index.html ]]; then path="${path%index.html}"; fi
      url="${origin%/}${path%.html}"
      limit=30
      if (( budget && deadline - SECONDS < limit )); then
        limit=$((deadline - SECONDS))
        if (( limit <= 0 )); then return 1; fi
      fi
      if ! response=$(curl -sS --compressed --max-time "$limit" --output "$body" \
        --write-out '%{http_code} cf-ray=%header{cf-ray} cache=%header{cf-cache-status}' \
        --globoff "$url"); then
        echo "Could not fetch $url ($response)" >&2
        return 1
      fi
      if [[ "$response" != "200 "* ]] || ! cmp "$file" "$body"; then
        echo "Site mismatch: $url (HTTP $response), expected $file" >&2
        return 1
      fi
    done
  done
}

# During propagation even a previously matching page can switch back to the old version.
matches=0
while true; do
  if verify "$@"; then
    matches=$((matches + 1))
    echo "Matched ${#files[@]} files on each of $# targets (consecutive passes: $matches)."
    if (( !budget || matches == 2 )); then exit 0; fi
  else
    matches=0
    if (( !budget )); then exit 1; fi
  fi
  if (( SECONDS + 5 >= deadline )); then
    echo "Site did not match the CI artifact in two consecutive passes within ${budget}s." >&2
    exit 1
  fi
  echo "Rechecking all targets in 5s ($((deadline - SECONDS))s remaining)."
  sleep 5
done
