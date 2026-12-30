#!/bin/bash
# tools.sh <folder> <certificates of this network, as a .crt>: Node, Pi, OpenCode and the libraries of OpenLab, taken out of the image of the neutral test, to be
# mounted in the official images of SWE-bench. `uv` runs the official grader.
set -eu
c=$(docker create openlab-bench:1)
trap 'docker rm -f "$c" >/dev/null' EXIT
mkdir -p "$1/opt"
docker cp -q "$c:/usr/local/bin" "$1/bin"
docker cp -q "$c:/usr/local/lib" "$1/lib"
docker cp -q "$c:/opt/node_modules" "$1/opt/node_modules"
# Those of the project must stay the ones found.
rm -f "$1"/bin/{pip*,py*}
cp "$(readlink -f "$(command -v uv)")" "$1/uv"
# The official grader downloads its parts: it must trust the network of this computer.
cp "$2" "$1/ca.crt"
