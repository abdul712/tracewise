import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { jpegSize } from '@main/recorder/jpeg'
import { ffmpegPath, hasFfmpeg } from './ffmpeg'

export interface Frame {
  ts: number
  data: Buffer
}

const FPS = 10

function even(n: number) {
  return Math.max(2, Math.floor(n / 2) * 2)
}

/** Feeds JPEG frames to ffmpeg at a constant frame rate, producing VP8 WebM. */
class Encoder {
  private proc: ChildProcessWithoutNullStreams
  private last: Frame | null = null
  readonly file: string
  private done: Promise<void>

  constructor(width: number, height: number) {
    this.file = join(tmpdir(), `tracewise-${randomUUID()}.webm`)
    const w = even(Math.min(width, 1440))
    const h = even(Math.round((w / width) * height))
    this.proc = spawn(ffmpegPath(), [
      '-loglevel', 'error', '-f', 'image2pipe', '-avioflags', 'direct', '-fpsprobesize', '0', '-probesize', '32', '-analyzeduration', '0',
      '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', 'pipe:0', '-y', '-an', '-r', String(FPS), '-c:v', 'vp8', '-qmin', '0', '-qmax', '50', '-crf', '10',
      '-deadline', 'realtime', '-speed', '8', '-b:v', '1M', '-threads', '1',
      '-vf', `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=0x16161c`,
      this.file,
    ])
    this.proc.stdin.on('error', () => undefined)
    this.done = new Promise((resolve) => this.proc.on('close', () => resolve()))
  }

  private start = 0
  private written = 0

  /** Frames go on a fixed time grid: the frame on screen at each tick is written once per tick. */
  push(frame: Frame) {
    if (!this.last) {
      this.start = frame.ts
      this.last = frame
      return
    }
    this.writeUntil(frame.ts)
    this.last = frame
  }

  private writeUntil(ts: number) {
    const target = Math.floor(((ts - this.start) * FPS) / 1000)
    // Cap a single gap at 30 s so a stalled clock cannot write minutes of identical frames.
    const n = Math.min(target - this.written, FPS * 30)
    for (let i = 0; i < n; i++) this.proc.stdin.write(this.last!.data)
    this.written = Math.max(this.written, target)
  }

  async finish(endTs = Date.now()): Promise<Buffer> {
    if (this.last) {
      this.writeUntil(endTs)
      if (this.written === 0) this.proc.stdin.write(this.last.data)
    }
    this.proc.stdin.end()
    await this.done
    try {
      return readFileSync(this.file)
    } finally {
      rmSync(this.file, { force: true })
    }
  }

  kill() {
    this.proc.kill()
    rmSync(this.file, { force: true })
  }
}

/**
 * Keeps the last N minutes of screen frames in memory for instant replay and,
 * when full video is on, streams every frame into a session-long WebM.
 */
export class VideoCapture {
  private ring: Frame[] = []
  private encoder: Encoder | null = null
  firstTs: number | null = null
  readonly available = hasFfmpeg()

  constructor(
    private replayMs: number,
    private fullVideo: boolean,
  ) {}

  push(data: Buffer, ts = Date.now()) {
    const frame = { ts, data }
    this.ring.push(frame)
    const cutoff = ts - this.replayMs - 5_000
    while (this.ring.length > 2 && this.ring[0].ts < cutoff) this.ring.shift()
    if (!this.fullVideo || !this.available) return
    if (!this.encoder) {
      const size = jpegSize(data)
      if (!size) return
      this.encoder = new Encoder(size.width, size.height)
      this.firstTs = ts
    }
    this.encoder.push(frame)
  }

  get hasFrames() {
    return this.ring.length > 0
  }

  /** Encode the buffered frames between two times into a WebM clip. */
  async clip(fromTs: number, toTs: number): Promise<{ data: Buffer; startedAt: number; durationMs: number } | null> {
    if (!this.available) return null
    const frames = this.ring.filter((f) => f.ts >= fromTs && f.ts <= toTs)
    // Include the frame on screen at the start of the window.
    const before = [...this.ring].reverse().find((f) => f.ts < fromTs)
    if (before) frames.unshift({ ts: fromTs, data: before.data })
    if (frames.length < 2) return null
    const size = jpegSize(frames[frames.length - 1].data)
    if (!size) return null
    const enc = new Encoder(size.width, size.height)
    for (const f of frames) enc.push(f)
    const data = await enc.finish(toTs)
    return { data, startedAt: frames[0].ts, durationMs: toTs - frames[0].ts }
  }

  async finish(): Promise<{ data: Buffer; startedAt: number } | null> {
    if (!this.encoder || this.firstTs === null) return null
    const data = await this.encoder.finish()
    this.encoder = null
    return data.length ? { data, startedAt: this.firstTs } : null
  }

  dispose() {
    this.encoder?.kill()
    this.ring = []
  }
}
