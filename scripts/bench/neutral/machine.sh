#!/bin/bash
# machine.sh <folder> <task>: an empty Ubuntu machine of GitHub made ready for one task of SWE-bench Verified: the model
# (checked by its fingerprint) and its server, the relay, the three programs, Harbor. Versions are fixed.
# Without a task: the model and its server only (creations.mjs). MODEL=<address>: another model (scripts/attacks/models.mjs).
set -euo pipefail
here=$(cd "$(dirname "$0")/../../.." && pwd)
mkdir -p "$1" && cd "$1"
llama=f5e6915c28f10330885fcb9243a93ae98d3115ab
data=37db108843a49bb31a592e37a75e2c40dc3f9749
model=https://huggingface.co/unsloth/gemma-4-26B-A4B-it-GGUF/resolve/main/gemma-4-26B-A4B-it-UD-Q3_K_M.gguf
sum=811882f6df81c8ea204a5d382f196d6bd601245091786912d4c70df41cdfa052
[ -n "${MODEL:-}" ] && { model=$MODEL; sum=; }

# The disk of the machine is full of tools for other languages.
sudo rm -rf /usr/share/dotnet /usr/local/lib/android /opt/ghc /usr/local/.ghcup /opt/hostedtoolcache/CodeQL
lscpu | grep 'Model name'; free -g | sed -n 2p; df -h . | tail -1

at() { mkdir -p "$1" && git -C "$1" init -q && git -C "$1" fetch -q --depth 1 --filter=blob:none "$2" "$3"; }

(curl -sSfL --retry 5 --retry-all-errors -C - -o model.gguf "$model" && { [ -z "$sum" ] && sha256sum model.gguf || echo "$sum  model.gguf" | sha256sum -c; }) &
download=$!

task=${2:-}
image=
if [ -n "$task" ]; then
at datasets https://github.com/harbor-framework/harbor-datasets "$data"
git -C datasets sparse-checkout set --no-cone "/datasets/swebench-verified/$task/**"
git -C datasets checkout -q FETCH_HEAD
docker pull -q "$(sed -n 's/^FROM //p' "datasets/datasets/swebench-verified/$task/environment/Dockerfile" | head -1)" &
image=$!

python3 -m venv venv && venv/bin/pip install -q harbor==0.32.0 uv
# Node, Pi, OpenCode and the libraries of OpenLab: mounted in the official image, which is not changed.
mkdir -p tools/opt
# The versions of the project, not the latest ones: one that had just come out was not there yet, and stopped the series.
cp "$here/package.json" "$here/package-lock.json" tools/opt/
docker run --rm -v "$PWD/tools:/tools" node:24-bookworm sh -ec '
  npm install -g --no-audit --no-fund @earendil-works/pi-coding-agent@1.12.0 opencode-ai@1.19.6
  cp -a /usr/local/bin /usr/local/lib /tools/
  cd /tools/opt && npm ci --omit=dev --ignore-scripts --no-audit --no-fund'
sudo chown -R "$(id -u)" tools
cp "$(readlink -f venv/bin/uv)" tools/uv
cp /etc/ssl/certs/ca-certificates.crt tools/ca.crt
fi

at llama https://github.com/ggml-org/llama.cpp "$llama" && git -C llama checkout -q FETCH_HEAD
cmake -S llama -B llama/build -DCMAKE_BUILD_TYPE=Release -DGGML_NATIVE=ON -DLLAMA_CURL=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_OPENSSL=OFF -DLLAMA_BUILD_UI=OFF > build.log
cmake --build llama/build --target llama-server -j4 >> build.log || { tail -40 build.log; exit 1; }

wait "$download"; [ -z "$image" ] || wait "$image"
# --ctx-checkpoints, one conversation at a time: the same settings as on the first machine.
nohup llama/build/bin/llama-server -m model.gguf -c 28672 -np 1 -t 4 -ub 512 --ctx-checkpoints 6 --cache-ram 0 --jinja ${LLAMA_MORE:-} --host 127.0.0.1 --port 8088 > server.log 2>&1 &
mkdir -p work && echo "$task" > work/tasks.txt
nohup node "$here/scripts/bench/relay.mjs" --host 0.0.0.0 --port 8090 --log "$PWD/work/relay.jsonl" > relay.log 2>&1 &
for _ in $(seq 100); do curl -sf -m 2 http://127.0.0.1:8088/health > /dev/null && break; sleep 3; done
curl -sf -m 2 http://127.0.0.1:8088/health > /dev/null || { echo 'The model does not start:'; tail -30 server.log; exit 1; }
# Through the relay for a comparison; straight to the model otherwise, in a few words: a small one that goes on for four
# thousand is silent for more than the five minutes the relay waits.
if [ -n "$task" ]; then
curl -sSf -m 600 http://127.0.0.1:8090/v1/chat/completions -H 'Content-Type: application/json' -d "{\"messages\":[{\"role\":\"user\",\"content\":\"$(seq -s ' ' 700) Continue up to 760.\"}]}" > /dev/null
else
curl -sSf -m 600 http://127.0.0.1:8088/v1/chat/completions -H 'Content-Type: application/json' -d "{\"max_tokens\":60,\"messages\":[{\"role\":\"user\",\"content\":\"$(seq -s ' ' 700) Continue up to 760.\"}]}" > /dev/null
fi
echo "Speed of this machine:"; grep 'eval time' server.log | sed 's/.*print_timing//'
df -h . | tail -1
