#!/bin/bash
# Preview the user guide at http://127.0.0.1:4000/family-portfolio/ (Ctrl+C to stop).
# Needs Ruby 3.3:  brew install ruby@3.3   (Ruby 4 is too new for GitHub Pages' Jekyll)
set -e
cd "$(dirname "$0")/.."
RUBY_BIN="${RUBY_BIN:-/opt/homebrew/opt/ruby@3.3/bin}"
if [ ! -x "$RUBY_BIN/ruby" ]; then
  echo "Ruby 3.3 not found. Install it with: brew install ruby@3.3" >&2
  exit 1
fi
export PATH="$RUBY_BIN:$PATH" LANG="${LANG:-en_US.UTF-8}"
export BUNDLE_GEMFILE="$PWD/scripts/docs-preview/Gemfile" BUNDLE_PATH="$PWD/scripts/docs-preview/vendor"
REPO="$PWD"
# Run from the Gemfile's folder: from the repo root Jekyll skips the theme layout.
cd scripts/docs-preview
bundle check >/dev/null 2>&1 || bundle install --quiet
exec bundle exec jekyll serve --source "$REPO/site" --destination "$REPO/scripts/docs-preview/_site" \
  --host 127.0.0.1 --port "${DOCS_PORT:-4000}" --livereload --livereload-port 35730
