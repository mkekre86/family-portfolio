#!/bin/bash
# Stops Family Portfolio gracefully, closing the database cleanly.
set -u
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/opt/homebrew/opt/node@24/bin:/usr/local/bin:$PATH"

PID_FILE="$(node server/config.js --data-dir)/app.pid"
if [ ! -f "$PID_FILE" ]; then
  echo "Family Portfolio is not running."
  exit 0
fi
PID="$(cat "$PID_FILE")"
if ! kill -0 "$PID" 2>/dev/null; then
  rm -f "$PID_FILE"
  echo "Family Portfolio was not running."
  exit 0
fi
kill -TERM "$PID"
for _ in $(seq 1 40); do
  if ! kill -0 "$PID" 2>/dev/null; then
    echo "Family Portfolio has stopped. Your data is saved."
    exit 0
  fi
  sleep 0.25
done
echo "The app did not stop in time."
exit 1
