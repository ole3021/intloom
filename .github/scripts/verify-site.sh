#!/usr/bin/env bash
set -euo pipefail

cd apps/site/dist
for file in index.html zh/index.html docs/index.html zh/docs/index.html \
  looms.html zh/looms.html docs/guide/quick-start.html zh/docs/guide/quick-start.html \
  static/search_index.{en,zh}.*.json SKILL.md skills/loom-develop/references/*.md \
  skills/loom-develop.tar.gz .well-known/agent-skills/index.json; do
  path="/${file%index.html}"
  path="${path%.html}"
  echo "Checking $path"
  curl -fsS --compressed --max-time 30 "${1%/}$path" | cmp "$file" -
done
