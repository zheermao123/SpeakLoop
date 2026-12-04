export interface PlayerUnit {
  id: string
  text: string
}

export type PlayerEvent =
  | { type: "start"; id: string }
  | { type: "synth"; id: string; seconds: number }
  | { type: "end" }
  | { type: "error"; id: string; message: string }

export interface Playable {
  play(): Promise<void>
  stop(): void
}

type Listener = (e: PlayerEvent) => void

interface FetchResult {
  buf: ArrayBuffer | null
  message: string
}

const CACHE_LIMIT = 50
const SYNTH_TICK_MS = 500
const FAIL_MESSAGE = "语音合成失败"

function messageOf(e: unknown): string {
  return e instanceof Error && e.message ? e.message : FAIL_MESSAGE
}

export class ReadingPlayer {
  private generation = 0
  private units: PlayerUnit[] = []
  private index = -1
  private current: string | null = null
  private audio: Playable | null = null
  private active = false
  private timer: ReturnType<typeof setInterval> | null = null
  private listeners = new Set<Listener>()
  private cache = new Map<string, Promise<FetchResult>>()

  constructor(
    private readonly opts: {
      fetchAudio: (text: string) => Promise<ArrayBuffer | null>
      createAudio: (buf: ArrayBuffer) => Playable
    },
  ) {}

  play(units: PlayerUnit[], startAt = 0): void {
    this.halt()
    if (units.length === 0) return
    const from = Number.isFinite(startAt) ? Math.min(Math.max(0, Math.floor(startAt)), units.length - 1) : 0
    this.units = units
    this.index = from
    this.active = true
    const gen = this.generation
    this.run(gen, from).catch(() => {
      if (gen === this.generation) this.stop()
    })
  }

  playText(text: string): void {
    this.play([{ id: "selection", text }])
  }

  stop(): void {
    if (this.halt()) this.emit({ type: "end" })
  }

  next(): void {
    this.jump(1)
  }

  prev(): void {
    this.jump(-1)
  }

  get currentId(): string | null {
    return this.current
  }

  get queue(): readonly PlayerUnit[] {
    return this.units
  }

  get playing(): boolean {
    return this.active
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private halt(): boolean {
    const wasActive = this.active
    this.generation++
    this.active = false
    this.clearTimer()
    if (this.audio) {
      const audio = this.audio
      this.audio = null
      try {
        audio.stop()
      } catch {
      }
    }
    this.units = []
    this.index = -1
    this.current = null
    return wasActive
  }

  private finish(): void {
    this.audio = null
    this.units = []
    this.index = -1
    this.current = null
    this.active = false
    this.emit({ type: "end" })
  }

  private jump(delta: number): void {
    if (!this.active) return
    const target = this.index + delta
    if (target >= this.units.length) {
      this.stop()
      return
    }
    this.play(this.units, target)
  }

  private async run(gen: number, from: number): Promise<void> {
    let i = from
    while (gen === this.generation && i >= 0 && i < this.units.length) {
      const unit = this.units[i]
      this.index = i
      this.current = unit.id
      const res = await this.synthesize(unit, gen)
      if (gen !== this.generation) return
      if (!res.buf) {
        this.emit({ type: "error", id: unit.id, message: res.message })
        i += 1
        continue
      }
      const next = this.units[i + 1]
      if (next) void this.fetch(next.text)
      const audio = this.createAudio(res.buf)
      if (!audio) {
        this.emit({ type: "error", id: unit.id, message: FAIL_MESSAGE })
        i += 1
        continue
      }
      this.emit({ type: "start", id: unit.id })
      try {
        await audio.play()
      } catch {
      }
      if (gen !== this.generation) return
      this.audio = null
      i += 1
    }
    if (gen !== this.generation) return
    this.finish()
  }

  private createAudio(buf: ArrayBuffer): Playable | null {
    try {
      const audio = this.opts.createAudio(buf)
      this.audio = audio
      return audio
    } catch {
      return null
    }
  }

  private synthesize(unit: PlayerUnit, gen: number): Promise<FetchResult> {
    const startedAt = Date.now()
    const tick = () => {
      if (gen !== this.generation) return
      this.emit({ type: "synth", id: unit.id, seconds: Math.floor((Date.now() - startedAt) / 1000) })
    }
    tick()
    const timer = setInterval(tick, SYNTH_TICK_MS)
    this.timer = timer
    return this.fetch(unit.text).finally(() => {
      if (this.timer === timer) this.timer = null
      clearInterval(timer)
    })
  }

  private clearTimer(): void {
    if (this.timer === null) return
    clearInterval(this.timer)
    this.timer = null
  }

  private fetch(text: string): Promise<FetchResult> {
    const hit = this.cache.get(text)
    if (hit) return hit
    const p = this.request(text).then(res => {
      if (!res.buf) this.cache.delete(text)
      return res
    })
    this.cache.set(text, p)
    if (this.cache.size > CACHE_LIMIT) {
      const oldest = this.cache.keys().next().value
      if (oldest !== undefined) this.cache.delete(oldest)
    }
    return p
  }

  private request(text: string): Promise<FetchResult> {
    let pending: Promise<ArrayBuffer | null>
    try {
      pending = this.opts.fetchAudio(text)
    } catch (e) {
      return Promise.resolve({ buf: null, message: messageOf(e) })
    }
    return pending.then(
      buf => ({ buf: buf && buf.byteLength > 0 ? buf : null, message: FAIL_MESSAGE }),
      e => ({ buf: null, message: messageOf(e) }),
    )
  }

  private emit(e: PlayerEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(e)
      } catch {
      }
    }
  }
}
