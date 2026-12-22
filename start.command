#!/bin/bash
# Double-click to start the exam game on a Mac (or run "bash start.command" on Linux):
# runs the local helper (if needed) and opens the browser.
cd "$(dirname "$0")" || exit 1
PORT="${EXAM_GAME_PORT:-8765}"
URL="http://127.0.0.1:$PORT/"

answering() { curl -s -o /dev/null --max-time 1 "$URL"; }

if ! answering; then
  mkdir -p progress
  if ! command -v python3 >/dev/null; then
    echo "Python 3 is not installed. See the README." >&2
    exit 1
  fi
  EXAM_GAME_PORT="$PORT" nohup python3 server/serve.py >progress/helper.log 2>&1 &
  disown
  for _ in $(seq 1 50); do
    answering && break
    sleep 0.1
  done
  if ! answering; then
    echo "The helper did not start. See progress/helper.log" >&2
    exit 1
  fi
fi

if command -v open >/dev/null; then open "$URL"; else xdg-open "$URL" >/dev/null 2>&1 || echo "Open $URL in your browser."; fi
