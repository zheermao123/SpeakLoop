export interface EnqueueHooks {
  timeoutMs?: number
  onSynthStart?: () => void
  onSynthDone?: () => void
  onPlayStart?: () => void
  onSettle?: () => void
}

interface Item {
  opts: EnqueueHooks
  buf: ArrayBuffer | null
  synthDone: boolean
  cancelled: boolean
  settled: boolean
  timer: ReturnType<typeof setTimeout> | null
  abort: (() => void) | null
}

export class AudioQueue {
  private items: Item[] = []
  private current: Item | null = null
  private idlep: Promise<void> | null = null
  private resolveIdle: (() => void) | null = null

  constructor(private readonly play: (buf: ArrayBuffer) => Promise<void>) {}

  get pending(): number {
    return this.items.length
  }

  get idle(): Promise<void> {
    if (this.current === null && this.items.length === 0) return Promise.resolve()
    if (!this.idlep) {
      this.idlep = new Promise<void>(resolve => {
        this.resolveIdle = resolve
      })
    }
    return this.idlep
  }

  enqueue(fetchAudio: () => Promise<ArrayBuffer | null>, opts?: EnqueueHooks): void {
    const item: Item = { opts: opts ?? {}, buf: null, synthDone: false, cancelled: false, settled: false, timer: null, abort: null }
    this.items.push(item)
    this.synth(item, fetchAudio)
  }

  stop(): void {
    this.dropPending()
    const cur = this.current
    if (cur) {
      cur.abort?.()
    } else {
      this.pump()
    }
  }

  clear(): void {
    this.dropPending()
    this.pump()
  }

  private dropPending(): void {
    const dropped = this.items
    this.items = []
    for (const it of dropped) {
      it.cancelled = true
      this.settle(it)
    }
  }

  private synth(item: Item, fetchAudio: () => Promise<ArrayBuffer | null>): void {
    item.opts.onSynthStart?.()
    let p: Promise<ArrayBuffer | null>
    try {
      p = Promise.resolve(fetchAudio())
    } catch {
      this.synthFailed(item)
      return
    }
    void p.then(
      buf => {
        if (item.cancelled || item.settled) return
        item.synthDone = true
        item.buf = buf && buf.byteLength > 0 ? buf : null
        if (item.buf) {
          item.opts.onSynthDone?.()
          this.pump()
        } else {
          this.synthFailed(item)
        }
      },
      () => {
        this.synthFailed(item)
      },
    )
  }

  private synthFailed(item: Item): void {
    if (item.cancelled || item.settled) return
    item.synthDone = true
    item.buf = null
    this.removeItem(item)
    this.settle(item)
    this.pump()
  }

  private removeItem(item: Item): void {
    const i = this.items.indexOf(item)
    if (i >= 0) this.items.splice(i, 1)
  }

  private settle(item: Item): void {
    if (item.settled) return
    item.settled = true
    if (item.timer) {
      clearTimeout(item.timer)
      item.timer = null
    }
    item.opts.onSettle?.()
  }

  private pump(): void {
    if (this.current) return
    for (;;) {
      const next = this.items[0]
      if (!next) break
      if (!next.synthDone) return
      this.items.shift()
      if (!next.buf) {
        this.settle(next)
        continue
      }
      this.startPlay(next, next.buf)
      return
    }
    this.resolveIdleIfEmpty()
  }

  private resolveIdleIfEmpty(): void {
    if (this.current !== null || this.items.length > 0) return
    if (this.resolveIdle) {
      const resolve = this.resolveIdle
      this.resolveIdle = null
      this.idlep = null
      resolve()
    }
  }

  private startPlay(item: Item, buf: ArrayBuffer): void {
    this.current = item
    item.opts.onPlayStart?.()
    const timeoutMs = item.opts.timeoutMs ?? 60000
    let ended = false
    const end = () => {
      if (ended) return
      ended = true
      this.endPlay(item)
    }
    item.timer = setTimeout(end, timeoutMs)
    item.abort = end
    let pp: Promise<void>
    try {
      pp = Promise.resolve(this.play(buf))
    } catch {
      end()
      return
    }
    void pp.then(end, end)
  }

  private endPlay(item: Item): void {
    if (this.current === item) this.current = null
    this.settle(item)
    this.pump()
  }
}
