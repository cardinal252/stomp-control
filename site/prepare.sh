#!/usr/bin/env bash
# Copies the user guide (docs/guide) and its screenshots into site/ for the GitHub Pages build.
# docs/guide stays the one source: it reads well on GitHub, and this adds the front matter the site needs and points
# links outside the guide (developer docs, changelog) at GitHub. The copies are git-ignored.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
site="$root/site"
guide="$root/docs/guide"
repo="https://github.com/cardinal252/stomp-control/blob/main"

# Page order in the sidebar, after Home (1) and Getting started (2): file|title.
pages="editing|Editing
presets-library|Presets, undo and the Library
live-and-tuner|Live mode and the tuner
models-irs|Captures and IRs
settings-midi|Settings and MIDI
shortcuts|Keyboard shortcuts
troubleshooting|Troubleshooting
limits|Known limits"

# A new guide page must be added to the list above, or it would silently be missing from the site.
for f in "$guide"/*.md; do
  name=$(basename "$f" .md)
  [ "$name" = README ] && continue
  printf '%s\n' "$pages" | grep -q "^$name|" || { echo "prepare.sh: add docs/guide/$name.md to the page list" >&2; exit 1; }
done

rm -rf "$site/guide" "$site/screenshots"
mkdir -p "$site/guide"
cp -R "$root/docs/screenshots" "$site/screenshots"

order=3
while IFS='|' read -r name title; do
  {
    printf -- '---\ntitle: "%s"\nnav_order: %d\n---\n\n' "$title" "$order"
    sed -E \
      -e 's#\]\(README\.md\)#]({{ "/" | relative_url }})#g' \
      -e "s#\\]\\(\\.\\./\\.\\./([^)]*)\\)#]($repo/\\1)#g" \
      -e "s#\\]\\(\\.\\./([A-Za-z0-9_-]+\\.md[^)]*)\\)#]($repo/docs/\\1)#g" \
      "$guide/$name.md"
  } > "$site/guide/$name.md"
  order=$((order + 1))
done <<< "$pages"

echo "site/: $(ls "$site/guide" | wc -l | tr -d ' ') guide pages, $(ls "$site/screenshots" | wc -l | tr -d ' ') screenshots"
