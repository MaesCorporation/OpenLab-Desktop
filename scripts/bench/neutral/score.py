"""score.py <work folder>...: marks, requests and tokens of each program, from Harbor's results and the relay's log."""

import collections
import datetime
import glob
import json
import sys


def when(text):
    return datetime.datetime.fromisoformat(text.replace("Z", "+00:00"))


totals = collections.defaultdict(lambda: [0] * 6)
for work in sys.argv[1:]:
    try:
        with open(f"{work}/relay.jsonl") as f:
            requests = [(when(r["at"]), r) for r in map(json.loads, f)]
        with open(f"{work}/results.txt") as f:
            results = [line.split() for line in f]
    except FileNotFoundError as e:
        print("Nothing to count:", e)
        continue
    for arm, task, mark, start, end in results:
        found = glob.glob(f"{work}/jobs/{arm}-{task}/*/result.json")
        result = json.load(open(found[0])) if found else {}
        # The time and the requests of the program alone, without the preparation and the checks.
        ran = result.get("agent_execution") or {}
        start, end = when(ran.get("started_at") or start), when(ran.get("finished_at") or end)
        error = (result.get("exception_info") or {}).get("exception_type", "")
        mine = [r for at, r in requests if start <= at <= end + datetime.timedelta(seconds=2)]
        read, wrote = (sum(r.get(k) or 0 for r in mine) for k in ("read", "wrote"))
        row = [mark in ("1", "1.0"), 1, len(mine), read, wrote, (end - start).total_seconds() / 60]
        print(f"{arm:9}{task:34}{mark:4}requests {row[2]:3}  read {read:8}  wrote {wrote:6}  min {row[5]:3.0f}  {error}")
        totals[arm] = [a + b for a, b in zip(totals[arm], row)]
print()
for arm, (won, tasks, asked, read, wrote, minutes) in totals.items():
    print(f"{arm:9}{won}/{tasks}  requests {asked}  read {read}  wrote {wrote}  min {minutes:.0f}")
