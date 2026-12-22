# Reading old films without any GPL part

A window (Chromium) reads MP4 (H.264, AAC), WebM and a few more. For the rest, OpenLab makes a copy the window can read,
on this computer, inside the closed box and without network: [server/media/convert.mjs](../../server/media/convert.mjs)
runs `vendor/video/video.cjs`, built here from [video.c](video.c) by [build.sh](build.sh).

## Why this one (December 2026, measured on the same Windows computer)

|                                      | PyAV 19.1 (before)                               | FFmpeg of node-av-lgpl 7.1              | **This build**                          | OpenCV 5.1                    | Nothing   |
| ------------------------------------ | ------------------------------------------------ | --------------------------------------- | --------------------------------------- | ----------------------------- | --------- |
| Licence                              | BSD, but its wheels hold x264 and x265 (**GPL**) | LGPL 3 or later                         | **LGPL 2.1 or later**, BSD              | Apache, FFmpeg LGPL 2.1       | none      |
| Added to the application             | 80 MB                                            | 50 to 145 MB                            | **16 MB** (6 MB compressed)             | 16 to 64 MB compressed        | 0         |
| Formats                              | all of FFmpeg                                    | all of FFmpeg                           | **all of FFmpeg**, see below            | pictures only, no sound       | MP4, WebM |
| Quality (SSIM, film of 60 s, MPEG-4) | 0.890                                            | same encoder                            | **0.897**                               | same encoder                  |           |
| One minute, 720 x 576                | 4.6 s                                            | not measured, same kind of code as PyAV | **7.5 s**                               | not measured                  |           |
| 30 s, 1920 x 1080, HEVC 10 bits      | 4.6 s                                            | not measured                            | **12 s**                                | not measured                  |           |
| Systems                              | all, one build each                              | all, but macOS 26 is asked for          | **one file for all**, macOS 12 included | macOS 15 is asked for         | all       |
| Safety                               | native code in the closed box                    | native code in the closed box           | **WebAssembly, in the closed box**      | native code in the closed box |           |
| Upkeep                               | done by others                                   | one person, 750 downloads a week        | `build.sh`, two and a half minutes      | done by others                |           |

It is slower than native code, and still several times faster than the film itself at these sizes.

## What it does not read

The same formats as before are read: all the decoders of FFmpeg 9.1 written in FFmpeg itself, with dav1d for AV1. Films
protected against copy (DRM), and formats that FFmpeg does not know, cannot be read: OpenLab says so, with the name of the
format when there is one, and proposes to export the film as MP4. It never writes H.264: the copy is a WebM (VP8, Opus),
or an MP4 when the picture can be kept as it is.

## Changing a version

Write it in `build.sh` with the SHA-256 of its archive, run it on Linux (or WSL), write the two SHA-256 it prints in
`vendor.lock.json`, then run `npx vitest run tests/files/video.test.mjs`: every format, the licence, and no GPL code. When
a version of OpenLab is published, the four archives named in `vendor/video/LICENSES.txt` are joined to it.
