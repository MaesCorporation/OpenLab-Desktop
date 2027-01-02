#!/bin/bash
# report.sh <folder made by machine.sh>: the marks and the tokens, then the traces, packed in the log itself so that
# they can be read where the artifacts cannot.
set -u
here=$(cd "$(dirname "$0")" && pwd)
cd "$1" || exit 1
python3 "$here/score.py" work
cp server.log work/ 2>/dev/null
find work -path work/tasks -prune -o -type f -size -3M -print0 | tar --null -T - -cJf traces.tar.xz
ls -la traces.tar.xz
echo "=== traces ==="; base64 -w 3000 traces.tar.xz; echo "=== end ==="
