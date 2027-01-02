#!/bin/bash
# The public benchmark Aider Polyglot, served and graded by Harbor: OpenLab, Pi and OpenCode, same model, same relay.
#   run.sh <harbor-datasets/datasets/aider_polyglot> <work folder> <tasks per language> <arm>...
# Arms: name=folder of an OpenLab, pi, opencode. The tasks are drawn by their fingerprint, before anything runs; the arms
# take turns on each task, so that a run stopped early still compares the same tasks.
# SKIP=<n>: without the first n of each language, already seen while OpenLab was being corrected.
# LARGE=<folder made by neutral/tools.sh>: the tasks of <work folder>/tasks.txt, from SWE-bench Verified, in their official
# images; the programs are mounted, not installed.
# SLOW=<n>: n times the official time, for all alike, on a machine that reads slowly.
# Needs: Docker with the image of neutral/Dockerfile (openlab-bench:1), harbor, and relay.mjs on 0.0.0.0:8090.
set -u
from=$(realpath "$1"); work=$(realpath "$2"); n=$3; shift 3
here=$(cd "$(dirname "$0")/../../.." && pwd)
export HARBOR_TELEMETRY=0 OPENAI_API_KEY=x PYTHONPATH="$here/scripts/bench/neutral" no_proxy='*'
url=http://172.17.0.1:8090/v1
pick() { ls -d "$from"/polyglot_"$1"_* | while read -r d; do echo "$(basename "$d" | sha256sum | cut -c1-16) $(basename "$d")"; done | sort | head -"$n" | tail -n +$((${SKIP:-0} + 1)) | cut -d' ' -f2; }
[ -n "${LARGE:-}" ] || paste -d'\n' <(pick python) <(pick javascript) > "$work/tasks.txt"
tools=""
[ -n "${LARGE:-}" ] && tools=",{\"type\":\"bind\",\"source\":\"$LARGE\",\"target\":\"/tools\",\"read_only\":true},{\"type\":\"bind\",\"source\":\"$LARGE/opt/node_modules\",\"target\":\"/opt/node_modules\",\"read_only\":true}"
while read -r t; do
  d="$work/tasks/$t"
  if [ ! -d "$d" ]; then
    mkdir -p "$work/tasks" && cp -r "$from/$t" "$d"
    # The image holds what the official one installs. The words of the task and its checks are not touched.
    # The Python of the project comes first, for all alike: the official image turns it on in ~/.bashrc, which the shell of
    # a program does not read. Without it, no program could run Sphinx nor scikit-learn (first series, 31 December 2026).
    if [ -n "${LARGE:-}" ]; then
      cp "$LARGE/uv" "$LARGE/ca.crt" "$d/environment/"
      { grep '^FROM swebench/' "$d/environment/Dockerfile"; printf 'WORKDIR /testbed\nCOPY uv /usr/local/bin/uv\nCOPY ca.crt /etc/ca-bench.crt\nENV SSL_CERT_FILE=/etc/ca-bench.crt PIP_CERT=/etc/ca-bench.crt REQUESTS_CA_BUNDLE=/etc/ca-bench.crt\nRUN mkdir -p /logs /root/.local/bin /root/.nvm && ln -s /usr/local/bin/uv /root/.local/bin/uv && touch /root/.local/bin/env && ln -s /tools/bin/node /usr/local/bin/node && echo "export PATH=/tools/bin:\\$PATH" > /root/.nvm/nvm.sh\nENV NODE_NO_WARNINGS=1 PI_OFFLINE=1 OPENCODE_DISABLE_AUTOUPDATE=1\nENV PATH=/opt/miniconda3/envs/testbed/bin:$PATH\n'; } > "$d/environment/Dockerfile.new" && mv "$d/environment/Dockerfile.new" "$d/environment/Dockerfile"
    else
      printf 'FROM openlab-bench:1\nCOPY workspace/ ./\n' > "$d/environment/Dockerfile"
    fi
  fi
  for a in "$@"; do
    name=${a%%=*}
    [ -e "$work/jobs/$name-$t/result.json" ] && continue
    case $a in
      oracle) o=(-a oracle) ;;
      pi) o=(-a agents:PiReady -m openai/gemma --base-url "$url" --api-key-name OPENAI_API_KEY --ak model_api=openai-completions --ak context_window=28000 --ak max_output_tokens=4000 --ak reasoning_effort=off) ;;
      # The same configuration as in duel.mjs: a provider of its own, so that OpenCode uses the plain chat interface.
      opencode) o=(-a opencode -m duel/gemma --skip-credential-checks --ak "opencode_config={\"provider\":{\"duel\":{\"npm\":\"@ai-sdk/openai-compatible\",\"name\":\"duel\",\"options\":{\"baseURL\":\"$url\",\"apiKey\":\"x\"},\"models\":{\"gemma\":{\"name\":\"gemma\",\"limit\":{\"context\":28000,\"output\":4000}}}}},\"small_model\":\"duel/gemma\",\"autoupdate\":false,\"share\":\"disabled\"}") ;;
      *) o=(-a agents:OpenLab -m "${DUEL_MODEL:-qwen/qwen3.5-9b}" --skip-credential-checks --ae OPENAI_BASE_URL="$url" --mounts "[{\"type\":\"bind\",\"source\":\"$(realpath "${a#*=}")\",\"target\":\"/opt/openlab\",\"read_only\":true}$tools]") ;;
    esac
    # Pi and OpenCode get the same mount, without OpenLab.
    [ -n "$tools" ] && case $a in pi | opencode | oracle) o+=(--mounts "[${tools#,}]") ;; esac
    date -u +%FT%TZ > "$work/start"
    harbor run -p "$d" "${o[@]}" --agent-timeout-multiplier "${SLOW:-1}" -o "$work/jobs" --job-name "$name-$t" -n 1 -y -q > "$work/last.log" 2>&1
    echo "$name $t $(cat "$work"/jobs/"$name-$t"/*/verifier/reward.txt 2>/dev/null || echo '?') $(cat "$work/start") $(date -u +%FT%TZ)" | tee -a "$work/results.txt"
  done
done < "$work/tasks.txt"
echo FIN
