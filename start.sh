#!/bin/bash
# Starts Family Portfolio in the background and opens the browser (macOS and Linux).
set -u
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/opt/homebrew/opt/node@24/bin:/usr/local/bin:$PATH"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Download the LTS version from https://nodejs.org and try again."
  exit 1
fi
if [ ! -d node_modules ]; then
  echo "First run: installing the app's components..."
  npm install --omit=dev || exit 1
fi

DATA_DIR="$(node server/config.js --data-dir)"
PORT="$(node server/config.js --port)"
mkdir -p "$DATA_DIR"
LOG="$DATA_DIR/app.log"

# server/index.js writes the PID file, and detects a copy that is already running.
nohup node server/index.js >>"$LOG" 2>&1 &
disown

for _ in $(seq 1 40); do
  if curl -fs "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
    echo "Family Portfolio is running at http://127.0.0.1:$PORT"
    echo "Your data is in $DATA_DIR"
    exit 0
  fi
  sleep 0.25
done
echo "The app did not start. See $LOG for details."
tail -n 5 "$LOG"
exit 1
