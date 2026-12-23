#!/usr/bin/env bash
# Builds vendor/video/video.wasm: the LGPL parts of FFmpeg, with libvpx, Opus and dav1d (BSD), and video.c beside this
# file. One file for Windows, macOS and Linux. No x264, no x265, nothing under the GPL: it stops if it finds some.
#
#   bash scripts/video/build.sh        on Linux (or WSL), with git, make, gcc, python3 and curl
#
# To change a version: write it here with the SHA-256 of its archive, run this again, run the tests
# (tests/security/video.test.mjs), then write the two new SHA-256 it prints in vendor.lock.json.
set -euo pipefail

EMSDK=7.0.5
FFMPEG=9.1    FFMPEG_SHA=1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433
OPUS=1.6.1    OPUS_SHA=6ffcb593207be92584df15b32466ed64bbec99109f007c82205f0194572411a1
DAV1D=1.5.5   DAV1D_SHA=ca96b1d0ba3f01f55de7231d775892b64994ba061aaeeaaa4f662a390b3abf9e
LIBVPX=1.17.0 LIBVPX_SHA=1020f184046187baa2985dbde38e0691f49c44088bca7a1842b0236c6081dc0a

HERE=$(cd "$(dirname "$0")" && pwd)
TO=$HERE/../../vendor/video
# Always the same place: the path is written in the file, and it must say nothing of who built it.
WORK=/tmp/openlab-video
OUT=$WORK/out
JOBS=$(nproc)
mkdir -p "$WORK/src" "$OUT" "$TO"
cd "$WORK"

if [ ! -d emsdk ]; then git clone -q --depth 1 --branch "$EMSDK" https://github.com/emscripten-core/emsdk.git; fi
./emsdk/emsdk install "$EMSDK" >/dev/null && ./emsdk/emsdk activate "$EMSDK" >/dev/null 2>&1
. ./emsdk/emsdk_env.sh >/dev/null 2>&1
[ -d venv ] || { python3 -m venv venv && venv/bin/pip install -q meson==1.13.1 ninja==1.13.2 pkgconf==3.0.7.post0; }
export PATH=$WORK/venv/bin:$PATH

cd src
get() { # file, address, SHA-256
  [ -f "$1" ] || curl -sfL "$2" -o "$1"
  echo "$3  $1" | sha256sum -c --quiet
  tar -xf "$1"
}
rm -rf ffmpeg-* opus-1* dav1d-* libvpx-*
get ffmpeg.tar.xz "https://ffmpeg.org/releases/ffmpeg-$FFMPEG.tar.xz" "$FFMPEG_SHA"
get opus.tar.gz "https://downloads.xiph.org/releases/opus/opus-$OPUS.tar.gz" "$OPUS_SHA"
get dav1d.tar.xz "https://downloads.videolan.org/pub/videolan/dav1d/$DAV1D/dav1d-$DAV1D.tar.xz" "$DAV1D_SHA"
get libvpx.tar.gz "https://github.com/webmproject/libvpx/archive/refs/tags/v$LIBVPX.tar.gz" "$LIBVPX_SHA"

FAST="-O3 -msimd128 -pthread"
step() { echo "[video] $1"; }

step "Opus $OPUS"
(cd "opus-$OPUS" && emconfigure ./configure --host=wasm32-unknown-emscripten --prefix="$OUT" --disable-shared --disable-doc \
  --disable-extra-programs --disable-intrinsics --disable-rtcd --disable-stack-protector --disable-hardening CFLAGS="$FAST" &&
  emmake make -j"$JOBS" install) >opus.log 2>&1

step "libvpx $LIBVPX (VP8, encoder only)"
(cd "libvpx-$LIBVPX" && CC=emcc CXX=em++ AR=emar LD=emcc STRIP=true NM=emnm emconfigure ./configure --target=generic-gnu --prefix="$OUT" \
  --disable-examples --disable-tools --disable-docs --disable-unit-tests --disable-vp9 --disable-vp8-decoder --enable-multithread \
  --enable-realtime-only --disable-runtime-cpu-detect --extra-cflags="$FAST" && emmake make -j"$JOBS" install) >libvpx.log 2>&1

step "dav1d $DAV1D"
cat >wasm.ini <<INI
[binaries]
c = 'emcc'
ar = 'emar'
strip = 'emstrip'
[host_machine]
system = 'emscripten'
cpu_family = 'wasm32'
cpu = 'wasm32'
endian = 'little'
[built-in options]
c_args = ['-O3', '-msimd128', '-pthread']
c_link_args = ['-pthread']
INI
(cd "dav1d-$DAV1D" && meson setup b --cross-file ../wasm.ini --prefix="$OUT" --libdir=lib --default-library=static --buildtype=release \
  -Denable_asm=false -Denable_tools=false -Denable_tests=false && ninja -C b install) >dav1d.log 2>&1

step "FFmpeg $FFMPEG (LGPL)"
export PKG_CONFIG_PATH=$OUT/lib/pkgconfig EM_PKG_CONFIG_PATH=$OUT/lib/pkgconfig
# Neither --enable-gpl nor --enable-nonfree nor --enable-version3: LGPL 2.1 or later. No network.
(cd "ffmpeg-$FFMPEG" && emconfigure ./configure --prefix="$OUT" --cc=emcc --cxx=em++ --ar=emar --ranlib=emranlib --nm=emnm \
  --enable-cross-compile --target-os=none --arch=wasm32 --cpu=generic --disable-asm --disable-autodetect --disable-programs --disable-doc \
  --disable-debug --disable-stripping --disable-network --disable-avdevice --disable-avfilter --disable-everything \
  --enable-pthreads --enable-zlib --enable-decoders --enable-demuxers --enable-parsers --enable-bsfs --enable-protocol=file \
  --enable-libvpx --enable-libopus --enable-libdav1d --disable-decoder=libopus \
  --enable-encoder=libvpx_vp8,libopus,aac,mjpeg --enable-muxer=mp4,webm,ogg,opus \
  --pkg-config=pkgconf --pkg-config-flags=--static --extra-cflags="$FAST -sUSE_ZLIB=1 -I$OUT/include" \
  --extra-ldflags="-pthread -sUSE_ZLIB=1 -L$OUT/lib" && emmake make -j"$JOBS" install) >ffmpeg.log 2>&1
grep -q '^License: LGPL version 2.1 or later' ffmpeg.log || { echo "[video] not the LGPL: refused"; exit 1; }

step "video.wasm"
cd "$WORK"
# Read as any other file by Node, without a page around; the work is shared between threads.
emcc $FAST -sUSE_ZLIB=1 -I"$OUT/include" "$HERE/video.c" -L"$OUT/lib" -lavformat -lavcodec -lswresample -lswscale -lavutil -lvpx -lopus -ldav1d \
  -sNODERAWFS=1 -sENVIRONMENT=node -sPROXY_TO_PTHREAD=1 -sPTHREAD_POOL_SIZE=14 -sEXIT_RUNTIME=1 \
  -sINITIAL_MEMORY=128MB -sALLOW_MEMORY_GROWTH=1 -sMAXIMUM_MEMORY=2GB -sSTACK_SIZE=2MB -sDEFAULT_PTHREAD_STACK_SIZE=1MB \
  -Wno-pthreads-mem-growth -o "$WORK/video.cjs"
if grep -aqE 'x264_encoder|x265_encoder|x265_api|xvid_encore|--enable-(gpl|nonfree)' video.wasm; then echo "[video] GPL code found: refused"; exit 1; fi
node video.cjs about | sed -n 2p
cp video.cjs video.wasm "$TO/"

{
  echo "vendor/video/video.wasm holds the programs below, linked with scripts/video/video.c by scripts/video/build.sh."
  echo "Both files are in the source code of OpenLab, so that anyone can change these libraries and build it again."
  echo
  echo "FFmpeg $FFMPEG   LGPL 2.1 or later   https://ffmpeg.org/releases/ffmpeg-$FFMPEG.tar.xz"
  echo "libvpx $LIBVPX  BSD 3-Clause        https://github.com/webmproject/libvpx/archive/refs/tags/v$LIBVPX.tar.gz"
  echo "Opus $OPUS     BSD 3-Clause        https://downloads.xiph.org/releases/opus/opus-$OPUS.tar.gz"
  echo "dav1d $DAV1D    BSD 2-Clause        https://downloads.videolan.org/pub/videolan/dav1d/$DAV1D/dav1d-$DAV1D.tar.xz"
  echo "zlib            zlib                https://zlib.net"
  echo "Emscripten $EMSDK  MIT              https://emscripten.org"
  echo "musl            MIT                 https://musl.libc.org"
  echo
  echo "FFmpeg was built without --enable-gpl and without --enable-nonfree: no x264, no x265."
  for f in "src/ffmpeg-$FFMPEG/COPYING.LGPLv2.1" "src/libvpx-$LIBVPX/LICENSE" "src/opus-$OPUS/COPYING" "src/dav1d-$DAV1D/COPYING" \
    emsdk/upstream/emscripten/LICENSE emsdk/upstream/emscripten/system/lib/libc/musl/COPYRIGHT; do
    printf '\n\n======== %s ========\n\n' "$(echo "$f" | sed -E 's#^(src|emsdk/upstream)/##')"
    cat "$f"
  done
} >"$TO/LICENSES.txt"
sha256sum "$TO/video.cjs" "$TO/video.wasm" | sed "s#$TO/##"
