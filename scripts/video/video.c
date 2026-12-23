// OpenLab's own way to open the films and sounds a window cannot read: AVI, WMV, MPEG, FLV, MKV with old sounds…
// It only uses the LGPL parts of FFmpeg, with libvpx, Opus and dav1d (BSD): no x264, no x265, nothing under the GPL.
// Compiled to WebAssembly by build.sh: one file for Windows, macOS and Linux, run by Node inside the closed box.
//
//   convert <source> <target>               target.mp4 (picture copied), target.webm (made again) or target.ogg (a sound)
//   frames <source> <from> <to> <count>     pictures between two moments: 000_12.40.jpg…
//
// The last line it prints is “MADE {…}”; what went wrong is said on the error output, and the exit code is not 0.
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include <libavcodec/avcodec.h>
#include <libavformat/avformat.h>
#include <libavutil/audio_fifo.h>
#include <libavutil/display.h>
#include <libavutil/imgutils.h>
#include <libavutil/opt.h>
#include <libswresample/swresample.h>
#include <libswscale/swscale.h>

#define THREADS 4
#define SOUND_RATE 48000

static void fail(const char *what, int err) {
  char why[AV_ERROR_MAX_STRING_SIZE] = "";
  if (err) av_strerror(err, why, sizeof(why));
  fprintf(stderr, "%s%s%s\n", what, err ? ": " : "", why);
  exit(1);
}
static void must(int err, const char *what) {
  if (err < 0) fail(what, err);
}

/** A stream being read, and what is made of it. */
typedef struct Track {
  AVStream *in, *out;
  AVCodecContext *dec, *enc;
  int copy, done, damaged;
  int64_t last;
} Track;

static AVFormatContext *box, *out;
static AVPacket *packet, *made;
static AVFrame *frame;
static double zero, length;

static void open_source(const char *source) {
  char name[1024];
  snprintf(name, sizeof(name), "file:%s", source); // “C:” is not a protocol
  AVDictionary *o = NULL;
  av_dict_set(&o, "protocol_whitelist", "file", 0); // a list of addresses is not followed
  must(avformat_open_input(&box, name, NULL, &o), "source");
  av_dict_free(&o);
  must(avformat_find_stream_info(box, NULL), "source");
  zero = box->start_time == AV_NOPTS_VALUE ? 0 : box->start_time / 1e6;
  length = box->duration == AV_NOPTS_VALUE ? 0 : box->duration / 1e6;
  packet = av_packet_alloc();
  made = av_packet_alloc();
  frame = av_frame_alloc();
}

static AVCodecContext *decoder(AVStream *s) {
  const AVCodec *c = avcodec_find_decoder(s->codecpar->codec_id);
  if (!c) return NULL;
  AVCodecContext *d = avcodec_alloc_context3(c);
  avcodec_parameters_to_context(d, s->codecpar);
  d->pkt_timebase = s->time_base;
  d->thread_count = THREADS;
  return avcodec_open2(d, c, NULL) < 0 ? NULL : d;
}

/** The first stream of this kind that can be read; the cover of an album is not a film. */
static AVStream *find(enum AVMediaType type) {
  const char *unknown = NULL;
  for (unsigned i = 0; i < box->nb_streams; i++) {
    AVStream *s = box->streams[i];
    if (s->codecpar->codec_type != type || (s->disposition & (AV_DISPOSITION_ATTACHED_PIC | AV_DISPOSITION_TIMED_THUMBNAILS))) continue;
    if (avcodec_find_decoder(s->codecpar->codec_id)) return s;
    unknown = avcodec_get_name(s->codecpar->codec_id);
  }
  if (unknown) printf("UNKNOWN %s\n", unknown);
  return NULL;
}

static double when(int64_t pts, AVRational base) { return pts == AV_NOPTS_VALUE ? NAN : pts * av_q2d(base) - zero; }

static void tell(double t) {
  static int told = -1;
  int part = length > 0 && t > 0 ? (int)(100 * t / length) : 0;
  if (part < told + 5) return;
  told = part;
  printf("%d %%\n", part > 100 ? 100 : part);
  fflush(stdout);
}

// --- Pictures ------------------------------------------------------------------------------------------------

/** Quarter turns to the right that put a picture upright: a telephone films lying down and says so beside it. */
static int turns(AVStream *s) {
  const AVPacketSideData *m =
      av_packet_side_data_get(s->codecpar->coded_side_data, s->codecpar->nb_coded_side_data, AV_PKT_DATA_DISPLAYMATRIX);
  if (!m || m->size < 36) return 0;
  double a = av_display_rotation_get((const int32_t *)m->data);
  return isnan(a) ? 0 : ((int)lround(-a / 90) % 4 + 4) % 4;
}

typedef struct Painter {
  struct SwsContext *sws;
  int w, h, turn, seen_w, seen_h, seen_format; // the last picture received: some films change on the way
  enum AVPixelFormat format;
} Painter;

/** The size once square pixels, upright and no larger than `most`, always even. */
static void painter(Painter *p, AVStream *s, int w, int h, int most, enum AVPixelFormat format) {
  AVRational sar = av_guess_sample_aspect_ratio(box, s, NULL);
  double wide = w * (sar.num > 0 && sar.den > 0 ? av_q2d(sar) : 1), scale = most / fmax(wide, h);
  if (scale > 1) scale = 1;
  p->turn = turns(s);
  p->w = FFMAX(2, (int)lround(wide * scale / 2) * 2);
  p->h = FFMAX(2, (int)lround(h * scale / 2) * 2);
  p->format = format;
}

static AVFrame *picture(int w, int h, enum AVPixelFormat format) {
  AVFrame *f = av_frame_alloc();
  f->width = w;
  f->height = h;
  f->format = format;
  must(av_frame_get_buffer(f, 0), "memory");
  return f;
}

static AVFrame *painted(Painter *p, const AVFrame *f) {
  if (f->width == p->w && f->height == p->h && f->format == p->format && !p->turn) return av_frame_clone(f);
  if (!p->sws || p->seen_w != f->width || p->seen_h != f->height || p->seen_format != f->format) {
    sws_freeContext(p->sws);
    p->sws = sws_getContext(f->width, f->height, f->format, p->w, p->h, p->format, SWS_BILINEAR, NULL, NULL, NULL);
    if (!p->sws) return NULL;
    p->seen_w = f->width;
    p->seen_h = f->height;
    p->seen_format = f->format;
  }
  AVFrame *flat = picture(p->w, p->h, p->format);
  sws_scale(p->sws, (const uint8_t *const *)f->data, f->linesize, 0, f->height, flat->data, flat->linesize);
  if (!p->turn) return flat;
  AVFrame *up = p->turn == 2 ? picture(p->w, p->h, p->format) : picture(p->h, p->w, p->format);
  for (int i = 0; i < 3; i++) {
    int w = i ? p->w / 2 : p->w, h = i ? p->h / 2 : p->h;
    for (int y = 0; y < h; y++) {
      const uint8_t *from = flat->data[i] + y * flat->linesize[i];
      for (int x = 0; x < w; x++) {
        int tx = p->turn == 1 ? h - 1 - y : p->turn == 2 ? w - 1 - x : y;
        int ty = p->turn == 1 ? x : p->turn == 2 ? h - 1 - y : w - 1 - x;
        up->data[i][ty * up->linesize[i] + tx] = from[x];
      }
    }
  }
  av_frame_free(&flat);
  return up;
}

// --- Converting ----------------------------------------------------------------------------------------------

/** What the window already reads: the picture is then copied as it is, a minute of film in a second. */
static int readable(const AVCodecParameters *c) {
  switch (c->codec_id) {
    case AV_CODEC_ID_AAC:
    case AV_CODEC_ID_MP3:
    case AV_CODEC_ID_OPUS:
      return 1;
    case AV_CODEC_ID_H264:
    case AV_CODEC_ID_VP9:
    case AV_CODEC_ID_AV1:
      return c->format == AV_PIX_FMT_YUV420P || c->format == AV_PIX_FMT_YUVJ420P;
    default:
      return 0;
  }
}

static void write_all(Track *t) {
  while (avcodec_receive_packet(t->enc, made) >= 0) {
    av_packet_rescale_ts(made, t->enc->time_base, t->out->time_base);
    made->stream_index = t->out->index;
    must(av_interleaved_write_frame(out, made), "writing");
  }
}

static AVCodecContext *encoder(const char *name) {
  const AVCodec *c = avcodec_find_encoder_by_name(name);
  if (!c) fail(name, AVERROR_ENCODER_NOT_FOUND);
  AVCodecContext *e = avcodec_alloc_context3(c);
  if (out && (out->oformat->flags & AVFMT_GLOBALHEADER)) e->flags |= AV_CODEC_FLAG_GLOBAL_HEADER;
  return e;
}

static Painter film;
static void start_film(Track *t) {
  AVCodecParameters *c = t->in->codecpar;
  painter(&film, t->in, c->width, c->height, 1280, AV_PIX_FMT_YUV420P);
  AVRational rate = av_guess_frame_rate(box, t->in, NULL);
  if (rate.num <= 0 || av_q2d(rate) > 60) rate = (AVRational){30, 1};
  AVCodecContext *e = t->enc = encoder("libvpx");
  e->width = film.turn % 2 ? film.h : film.w;
  e->height = film.turn % 2 ? film.w : film.h;
  e->pix_fmt = film.format;
  e->time_base = (AVRational){1, 1000};
  e->framerate = rate;
  e->bit_rate = 1800000;
  e->thread_count = THREADS;
  av_opt_set(e->priv_data, "deadline", "realtime", 0);
  av_opt_set(e->priv_data, "cpu-used", "-6", 0); // a fixed speed: “8” would slow down to last as long as the film
  av_opt_set(e->priv_data, "lag-in-frames", "0", 0);
  av_opt_set(e->priv_data, "crf", "30", 0);
  must(avcodec_open2(e, NULL, NULL), "picture");
  t->last = -1;
}

static void film_frame(Track *t, AVFrame *f) {
  double at = when(f->best_effort_timestamp, t->in->time_base);
  int64_t ms = isnan(at) ? t->last + (int64_t)(1000 / av_q2d(t->enc->framerate)) : llround(at * 1000);
  if (t->done && ms < t->last + 16) return; // more than sixty a second: nobody sees them
  AVFrame *p = painted(&film, f);
  if (!p) return;
  p->pts = t->last = ms < 0 ? 0 : ms;
  if (avcodec_send_frame(t->enc, p) >= 0) t->done++;
  av_frame_free(&p);
  write_all(t);
  tell(ms / 1000.0);
}

static SwrContext *turner;
static AVAudioFifo *waiting;
static int64_t clock_at = AV_NOPTS_VALUE; // in samples, of the first one that waits
static int heard_rate, heard_format, heard_channels;

static void start_sound(Track *t, const char *name) {
  AVCodecContext *e = t->enc = encoder(name);
  e->sample_rate = SOUND_RATE;
  av_channel_layout_default(&e->ch_layout, t->dec->ch_layout.nb_channels > 1 ? 2 : 1);
  e->sample_fmt = strcmp(name, "aac") ? AV_SAMPLE_FMT_FLT : AV_SAMPLE_FMT_FLTP;
  e->bit_rate = 96000;
  e->time_base = (AVRational){1, SOUND_RATE};
  must(avcodec_open2(e, NULL, NULL), "sound");
  waiting = av_audio_fifo_alloc(e->sample_fmt, e->ch_layout.nb_channels, SOUND_RATE);
}

static void write_sound(Track *t, int all) {
  AVCodecContext *e = t->enc;
  int size = e->frame_size ? e->frame_size : 960, have;
  while ((have = av_audio_fifo_size(waiting)) >= size || (all && have > 0)) {
    AVFrame *f = av_frame_alloc();
    f->nb_samples = FFMIN(have, size);
    f->format = e->sample_fmt;
    f->sample_rate = SOUND_RATE;
    av_channel_layout_copy(&f->ch_layout, &e->ch_layout);
    must(av_frame_get_buffer(f, 0), "memory");
    av_audio_fifo_read(waiting, (void **)f->data, f->nb_samples);
    f->pts = clock_at;
    clock_at += f->nb_samples;
    if (avcodec_send_frame(e, f) >= 0) t->done++;
    av_frame_free(&f);
    write_all(t);
  }
}

static void sound_frame(Track *t, AVFrame *f, int alone) {
  AVCodecContext *e = t->enc;
  if (f && (!turner || heard_rate != f->sample_rate || heard_format != f->format || heard_channels != f->ch_layout.nb_channels)) {
    swr_free(&turner);
    AVChannelLayout from = {0};
    if (f->ch_layout.order == AV_CHANNEL_ORDER_UNSPEC) av_channel_layout_default(&from, f->ch_layout.nb_channels);
    else av_channel_layout_copy(&from, &f->ch_layout);
    if (swr_alloc_set_opts2(&turner, &e->ch_layout, e->sample_fmt, SOUND_RATE, &from, f->format, f->sample_rate, 0, NULL) < 0 || swr_init(turner) < 0) return;
    heard_rate = f->sample_rate;
    heard_format = f->format;
    heard_channels = f->ch_layout.nb_channels;
  }
  if (!turner) return;
  int room = f ? swr_get_out_samples(turner, f->nb_samples) : swr_get_out_samples(turner, 0);
  if (f) {
    // The sound stays with the picture: it starts when it starts, and a hole in the file stays a hole.
    double at = when(f->best_effort_timestamp, t->in->time_base);
    int64_t next = clock_at == AV_NOPTS_VALUE ? 0 : clock_at + av_audio_fifo_size(waiting);
    int64_t want = isnan(at) ? next : llround(at * SOUND_RATE);
    if (clock_at == AV_NOPTS_VALUE) clock_at = want > 0 ? want : 0;
    else if (want > next + SOUND_RATE / 5) {
      write_sound(t, 1);
      clock_at = want;
    }
  }
  if (room <= 0) return;
  uint8_t **data = NULL;
  int line;
  must(av_samples_alloc_array_and_samples(&data, &line, e->ch_layout.nb_channels, room, e->sample_fmt, 0), "memory");
  int n = swr_convert(turner, data, room, f ? (const uint8_t **)f->extended_data : NULL, f ? f->nb_samples : 0);
  if (n > 0) av_audio_fifo_write(waiting, (void **)data, n);
  av_freep(&data[0]);
  av_freep(&data);
  write_sound(t, 0);
  if (alone && f) tell(clock_at / (double)SOUND_RATE);
}

static void decode(Track *t, const AVPacket *p, int alone) {
  int err = avcodec_send_packet(t->dec, p);
  if (err < 0 && err != AVERROR(EAGAIN) && err != AVERROR_EOF) t->damaged++; // the other moments are still worth seeing
  while ((err = avcodec_receive_frame(t->dec, frame)) >= 0) {
    if (t->in->codecpar->codec_type == AVMEDIA_TYPE_VIDEO) film_frame(t, frame);
    else sound_frame(t, frame, alone);
    av_frame_unref(frame);
  }
  if (err < 0 && err != AVERROR(EAGAIN) && err != AVERROR_EOF) t->damaged++;
}

static void copy(Track *t) {
  if (packet->dts == AV_NOPTS_VALUE) return;
  int64_t start = (int64_t)(zero * AV_TIME_BASE);
  av_packet_rescale_ts(packet, t->in->time_base, t->out->time_base);
  int64_t off = av_rescale_q(start, AV_TIME_BASE_Q, t->out->time_base);
  packet->dts -= off;
  if (packet->pts != AV_NOPTS_VALUE) packet->pts -= off;
  if (t->done && packet->dts <= t->last) packet->dts = t->last + 1;
  if (packet->pts != AV_NOPTS_VALUE && packet->pts < packet->dts) packet->pts = packet->dts;
  t->last = packet->dts;
  if (t->in->codecpar->codec_type == AVMEDIA_TYPE_VIDEO) tell(packet->dts * av_q2d(t->out->time_base));
  packet->stream_index = t->out->index;
  packet->pos = -1;
  must(av_interleaved_write_frame(out, packet), "writing");
  t->done++;
}

static void convert(const char *source, const char *target) {
  open_source(source);
  Track v = {.in = find(AVMEDIA_TYPE_VIDEO)}, a = {.in = find(AVMEDIA_TYPE_AUDIO)};
  if (!v.in && !a.in) fail("no picture and no sound", 0);
  // Pictures of an AVI have no time of their own: they are made again.
  v.copy = v.in && readable(v.in->codecpar) && strcmp(box->iformat->name, "avi") && strcmp(box->iformat->name, "mpeg");
  a.copy = a.in && v.copy && readable(a.in->codecpar);
  if (v.in && !v.copy && !(v.dec = decoder(v.in))) fail("picture", AVERROR_DECODER_NOT_FOUND);
  if (a.in && !a.copy && !(a.dec = decoder(a.in))) a.in = NULL;

  char name[1024];
  snprintf(name, sizeof(name), "%s.%s", target, !v.in ? "ogg" : v.copy ? "mp4" : "webm");
  must(avformat_alloc_output_context2(&out, NULL, NULL, name), "writing");
  out->flags |= AVFMT_FLAG_BITEXACT; // the same film gives the same file; also, no source of chance is there on Windows
  for (int i = 0; i < 2; i++) {
    Track *t = i ? &a : &v;
    if (!t->in) continue;
    if (!t->copy) i ? start_sound(t, v.copy ? "aac" : "libopus") : start_film(t);
    t->out = avformat_new_stream(out, NULL);
    if (t->copy) {
      avcodec_parameters_copy(t->out->codecpar, t->in->codecpar);
      t->out->codecpar->codec_tag = 0;
      t->out->time_base = t->in->time_base;
      t->out->sample_aspect_ratio = t->in->sample_aspect_ratio;
    } else {
      avcodec_parameters_from_context(t->out->codecpar, t->enc);
      t->out->time_base = t->enc->time_base;
    }
  }
  char place[1032];
  snprintf(place, sizeof(place), "file:%s", name);
  must(avio_open(&out->pb, place, AVIO_FLAG_WRITE), "writing");
  AVDictionary *o = NULL;
  if (v.copy) av_dict_set(&o, "movflags", "faststart", 0);
  must(avformat_write_header(out, &o), "writing");
  av_dict_free(&o);

  int err;
  while ((err = av_read_frame(box, packet)) != AVERROR_EOF) {
    if (err == AVERROR(EAGAIN)) continue;
    if (err < 0) {
      v.damaged++;
      break;
    }
    Track *t = v.in && packet->stream_index == v.in->index ? &v : a.in && packet->stream_index == a.in->index ? &a : NULL;
    if (t && t->copy) copy(t);
    else if (t) decode(t, packet, !v.in);
    av_packet_unref(packet);
  }
  if (v.dec) decode(&v, NULL, 0);
  if (a.dec) {
    decode(&a, NULL, !v.in);
    if (turner) sound_frame(&a, NULL, 0);
    if (clock_at != AV_NOPTS_VALUE) write_sound(&a, 1);
  }
  for (int i = 0; i < 2; i++) {
    Track *t = i ? &a : &v;
    if (!t->enc) continue;
    avcodec_send_frame(t->enc, NULL);
    write_all(t);
  }
  must(av_write_trailer(out), "writing");
  avio_closep(&out->pb);
  if (!v.done && !a.done) fail("nothing could be decoded", 0);
  printf("MADE {\"file\":\"%s\",\"frames\":%d,\"sound\":%d,\"damaged\":%d}\n", name, v.done, a.done, v.damaged + a.damaged);
}

// --- A few pictures --------------------------------------------------------------------------------------------

static Painter page;
static void save(AVFrame *f, AVStream *s, double at, int n) {
  if (!page.w) painter(&page, s, f->width, f->height, 1024, AV_PIX_FMT_YUVJ420P);
  AVFrame *p = painted(&page, f);
  if (!p) return;
  AVCodecContext *e = encoder("mjpeg");
  e->width = p->width;
  e->height = p->height;
  e->pix_fmt = AV_PIX_FMT_YUVJ420P;
  e->color_range = AVCOL_RANGE_JPEG;
  e->time_base = (AVRational){1, 25};
  e->flags |= AV_CODEC_FLAG_QSCALE;
  e->global_quality = 3 * FF_QP2LAMBDA;
  p->quality = e->global_quality;
  p->color_range = AVCOL_RANGE_JPEG;
  p->pts = 0;
  must(avcodec_open2(e, NULL, NULL), "picture");
  avcodec_send_frame(e, p);
  avcodec_send_frame(e, NULL);
  if (avcodec_receive_packet(e, made) >= 0) {
    char name[64];
    snprintf(name, sizeof(name), "%03d_%.2f.jpg", n, at > 0 ? at : 0);
    FILE *file = fopen(name, "wb");
    if (!file) fail("writing", 0);
    fwrite(made->data, 1, made->size, file);
    fclose(file);
    av_packet_unref(made);
  }
  avcodec_free_context(&e);
  av_frame_free(&p);
}

static void frames(const char *source, double from, double to, int count) {
  open_source(source);
  Track v = {.in = find(AVMEDIA_TYPE_VIDEO)};
  if (!v.in || !(v.dec = decoder(v.in))) fail("no picture", 0);
  av_seek_frame(box, v.in->index, (int64_t)((FFMAX(0, from) + zero) / av_q2d(v.in->time_base)), AVSEEK_FLAG_BACKWARD);
  double gap = (to - from) / FFMAX(1, count - 1), late_at = 0;
  AVFrame *late = NULL;
  int n = 0, ended = 0;
  while (n < count && !ended) {
    int err = av_read_frame(box, packet);
    if (err >= 0 && packet->stream_index != v.in->index) {
      av_packet_unref(packet);
      continue;
    }
    avcodec_send_packet(v.dec, err < 0 ? NULL : packet);
    av_packet_unref(packet);
    if (err < 0) ended = 1;
    while (n < count && avcodec_receive_frame(v.dec, frame) >= 0) {
      double at = when(frame->best_effort_timestamp, v.in->time_base);
      if (isnan(at)) continue;
      if (at > to + 0.05 && n) {
        ended = 1;
        break;
      }
      av_frame_free(&late);
      if (at + 0.02 < from + n * gap) {
        late = av_frame_clone(frame);
        late_at = at;
        continue;
      }
      save(frame, v.in, at, n++);
    }
  }
  // The end was asked for, a little after the last picture.
  if (late && n < count) save(late, v.in, late_at, n++);
  printf("MADE {\"pictures\":%d}\n", n);
}

int main(int argc, char **argv) {
  av_log_set_level(AV_LOG_FATAL);
  if (argc == 4 && !strcmp(argv[1], "convert")) convert(argv[2], argv[3]);
  else if (argc == 6 && !strcmp(argv[1], "frames")) frames(argv[2], atof(argv[3]), atof(argv[4]), atoi(argv[5]));
  else if (argc == 2 && !strcmp(argv[1], "about")) printf("%s\n%s\n%s\n", av_version_info(), avcodec_license(), avcodec_configuration());
  else fail("convert <source> <target> | frames <source> <from> <to> <count>", 0);
  fflush(stdout);
  return 0;
}
