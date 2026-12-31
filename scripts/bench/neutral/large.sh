#!/bin/bash
# large.sh <folder made by machine.sh> <arm>...: the task of this machine, by each program in turn. OpenLab is this one.
set -u
here=$(cd "$(dirname "$0")/../../.." && pwd)
cd "$1" && shift
arms=(); for a in "$@"; do [ "$a" = openlab ] && a="openlab=$here"; arms+=("$a"); done
export PATH="$PWD/venv/bin:$PATH" LARGE="$PWD/tools" DUEL_MODEL=google/gemma-4-26b-a4b-it
"$here/scripts/bench/neutral/run.sh" datasets/datasets/swebench-verified work 0 "${arms[@]}"
# A mark that is missing is a failure of the machine, not of a program: said here, never counted as a zero.
grep -q ' ? ' work/results.txt && { tail -30 work/last.log; exit 1; }
exit 0
