import { expect, it, vi } from "vitest"
import { Playable, PlayerEvent, ReadingPlayer } from "@/lib/reading-player"

class FakeAudio implements Playable {
  readonly finished: Promise<void>
  stopped = false
  private resolve!: () => void

  constructor(readonly text: string) {
    this.finished = new Promise<void>(r => {
      this.resolve = r
    })
  }

  play() {
    return this.finished
  }

  stop() {
    this.stopped = true
    this.resolve()
  }

  end() {
    this.resolve()
  }
}

const encode = (text: string) => {
  const bytes = new TextEncoder().encode(text)
  const out = new ArrayBuffer(bytes.length)
  new Uint8Array(out).set(bytes)
  return out
}

const decode = (buf: ArrayBuffer) => new TextDecoder().decode(buf)

const unit = (id: string, text: string) => ({ id, text })

const tick = () => new Promise<void>(r => setTimeout(r, 0))

async function settle(times = 3) {
  for (let i = 0; i < times; i++) await tick()
}

function setup(fetchImpl?: (text: string) => Promise<ArrayBuffer | null>) {
  const events: PlayerEvent[] = []
  const audios: FakeAudio[] = []
  const fetchAudio = vi.fn(fetchImpl ?? (async (text: string) => encode(text)))
  const player = new ReadingPlayer({
    fetchAudio,
    createAudio: buf => {
      const a = new FakeAudio(decode(buf))
      audios.push(a)
      return a
    },
  })
  player.subscribe(e => events.push(e))
  const of = (type: PlayerEvent["type"]) => events.filter(e => e.type === type)
  const ids = (type: "start" | "synth" | "error") => of(type).map(e => (e as { id: string }).id)
  return { player, events, audios, fetchAudio, of, ids }
}

it("按顺序播放各单元并发出 start/end", async () => {
  const { player, audios, of, ids } = setup()
  player.play([unit("a", "one"), unit("b", "two"), unit("c", "three")])
  expect(player.playing).toBe(true)
  expect(player.currentId).toBe("a")
  await settle()
  expect(audios.map(a => a.text)).toEqual(["one"])
  expect(ids("start")).toEqual(["a"])
  expect(of("end")).toHaveLength(0)
  audios[0].end()
  await settle()
  expect(ids("start")).toEqual(["a", "b"])
  expect(player.currentId).toBe("b")
  expect(player.queue.map(u => u.id)).toEqual(["a", "b", "c"])
  audios[1].end()
  await settle()
  audios[2].end()
  await settle()
  expect(ids("start")).toEqual(["a", "b", "c"])
  expect(of("end")).toHaveLength(1)
  expect(player.playing).toBe(false)
  expect(player.currentId).toBeNull()
  expect(player.queue).toEqual([])
})

it("startAt 从指定单元开始", async () => {
  const { player, audios, ids } = setup()
  player.play([unit("a", "one"), unit("b", "two"), unit("c", "three")], 1)
  await settle()
  expect(player.currentId).toBe("b")
  expect(ids("start")).toEqual(["b"])
  audios[0].end()
  await settle()
  expect(ids("start")).toEqual(["b", "c"])
})

it("fetch 返回 null 的单元发出 error 并跳过", async () => {
  const { player, audios, of, ids } = setup(async text => (text === "two" ? null : encode(text)))
  player.play([unit("a", "one"), unit("b", "two"), unit("c", "three")])
  await settle()
  audios[0].end()
  await settle()
  expect(of("error")).toEqual([{ type: "error", id: "b", message: "语音合成失败" }])
  expect(ids("start")).toEqual(["a", "c"])
  expect(audios.map(a => a.text)).toEqual(["one", "three"])
  expect(player.currentId).toBe("c")
})

it("空 buffer 与 fetch 抛错都视为失败并跳过", async () => {
  const { player, audios, of } = setup(async text => {
    if (text === "two") return new ArrayBuffer(0)
    if (text === "three") throw new Error("boom")
    return encode(text)
  })
  player.play([unit("a", "one"), unit("b", "two"), unit("c", "three"), unit("d", "four")])
  await settle()
  audios[0].end()
  await settle()
  expect(of("error").map(e => (e as { message: string }).message)).toEqual(["语音合成失败", "boom"])
  expect(audios.map(a => a.text)).toEqual(["one", "four"])
})

it("全部单元失败时仍然发出 end", async () => {
  const { player, of } = setup(async () => null)
  player.play([unit("a", "one"), unit("b", "two")])
  expect(player.playing).toBe(true)
  await settle()
  expect(of("error")).toHaveLength(2)
  expect(of("end")).toHaveLength(1)
  expect(player.playing).toBe(false)
})

it("合成期间 stop() 阻止后续播放", async () => {
  let release!: (buf: ArrayBuffer) => void
  const { player, audios, of, ids } = setup(() => new Promise<ArrayBuffer>(r => (release = r)))
  player.play([unit("a", "one"), unit("b", "two")])
  await settle()
  expect(ids("synth")).toContain("a")
  player.stop()
  expect(player.playing).toBe(false)
  expect(player.currentId).toBeNull()
  expect(of("end")).toHaveLength(1)
  release(encode("one"))
  await settle()
  expect(audios).toHaveLength(0)
  expect(ids("start")).toEqual([])
  expect(of("end")).toHaveLength(1)
})

it("播放中 stop() 调用音频 stop，且旧 run 不再继续", async () => {
  const { player, audios, of, ids } = setup()
  player.play([unit("a", "one"), unit("b", "two")])
  await settle()
  player.stop()
  expect(audios[0].stopped).toBe(true)
  await settle()
  expect(audios).toHaveLength(1)
  expect(ids("start")).toEqual(["a"])
  expect(of("end")).toHaveLength(1)
})

it("空闲时 stop() 不发出事件", () => {
  const { player, events } = setup()
  player.stop()
  player.stop()
  expect(events).toEqual([])
  expect(player.playing).toBe(false)
})

it("空队列 play() 立即回到空闲", () => {
  const { player, events } = setup()
  player.play([])
  expect(player.playing).toBe(false)
  expect(player.queue).toEqual([])
  expect(events).toEqual([])
})

it("快速连续 play() 只播放最新队列", async () => {
  const gates = new Map<string, (buf: ArrayBuffer) => void>()
  const { player, audios, ids } = setup(text => new Promise<ArrayBuffer>(r => gates.set(text, r)))
  player.play([unit("a", "one"), unit("b", "two")])
  player.play([unit("x", "six"), unit("y", "seven")])
  expect(player.currentId).toBe("x")
  expect(player.queue.map(u => u.id)).toEqual(["x", "y"])
  for (const text of ["one", "two", "six", "seven"]) gates.get(text)?.(encode(text))
  await settle()
  expect(audios.map(a => a.text)).toEqual(["six"])
  expect(ids("start")).toEqual(["x"])
})

it("合成期间 next() 立即切到下一单元，旧请求结果被忽略", async () => {
  let release!: (buf: ArrayBuffer) => void
  const { player, audios } = setup(text =>
    text === "one" ? new Promise<ArrayBuffer>(r => (release = r)) : Promise.resolve(encode(text)),
  )
  player.play([unit("a", "one"), unit("b", "two")])
  await settle()
  player.next()
  await settle()
  expect(player.currentId).toBe("b")
  expect(audios.map(a => a.text)).toEqual(["two"])
  release(encode("one"))
  await settle()
  expect(audios.map(a => a.text)).toEqual(["two"])
})

it("next/prev 在队列内跳转并夹紧，越过末尾时停止", async () => {
  const { player, audios, of } = setup()
  player.play([unit("a", "one"), unit("b", "two"), unit("c", "three")])
  await settle()
  player.prev()
  await settle()
  expect(player.currentId).toBe("a")
  expect(audios.map(a => a.text)).toEqual(["one", "one"])
  expect(audios[0].stopped).toBe(true)
  player.next()
  await settle()
  expect(player.currentId).toBe("b")
  player.next()
  await settle()
  expect(player.currentId).toBe("c")
  expect(audios.map(a => a.text)).toEqual(["one", "one", "two", "three"])
  player.next()
  expect(player.playing).toBe(false)
  expect(player.queue).toEqual([])
  expect(of("end")).toHaveLength(1)
})

it("空闲时 next/prev 为无操作", () => {
  const { player, events } = setup()
  player.next()
  player.prev()
  expect(player.playing).toBe(false)
  expect(events).toEqual([])
})

it("单元开始播放时预取下一单元，同文本只请求一次", async () => {
  let release!: (buf: ArrayBuffer) => void
  const { player, audios, fetchAudio } = setup(text =>
    text === "one" ? new Promise<ArrayBuffer>(r => (release = r)) : Promise.resolve(encode(text)),
  )
  player.play([unit("a", "one"), unit("b", "two"), unit("c", "three")])
  await settle()
  expect(fetchAudio.mock.calls.map(c => c[0])).toEqual(["one"])
  release(encode("one"))
  await settle()
  expect(audios.map(a => a.text)).toEqual(["one"])
  expect(fetchAudio.mock.calls.map(c => c[0])).toEqual(["one", "two"])
  audios[0].end()
  await settle()
  expect(fetchAudio.mock.calls.map(c => c[0])).toEqual(["one", "two", "three"])
  expect(audios.map(a => a.text)).toEqual(["one", "two"])
  audios[1].end()
  await settle()
  expect(audios.map(a => a.text)).toEqual(["one", "two", "three"])
  expect(fetchAudio).toHaveBeenCalledTimes(3)
  player.play([unit("a", "one")])
  await settle()
  expect(fetchAudio).toHaveBeenCalledTimes(3)
  expect(audios[3].text).toBe("one")
})

it("预取缓存上限 50 条，淘汰最旧条目", async () => {
  const { player, audios, fetchAudio } = setup()
  const many = Array.from({ length: 52 }, (_, i) => unit(`u${i}`, `t${i}`))
  player.play(many)
  for (let i = 0; i < many.length; i++) {
    await settle()
    audios[i].end()
  }
  await settle()
  expect(fetchAudio).toHaveBeenCalledTimes(52)
  player.play([unit("a", "t0")])
  await settle()
  expect(fetchAudio).toHaveBeenCalledTimes(53)
  player.play([unit("b", "t51")])
  await settle()
  expect(fetchAudio).toHaveBeenCalledTimes(53)
})

it("失败的请求不进缓存，下次会重试", async () => {
  let fail = true
  const { player, audios, fetchAudio } = setup(async text => (fail ? null : encode(text)))
  player.play([unit("a", "one")])
  await settle()
  expect(fetchAudio).toHaveBeenCalledTimes(1)
  fail = false
  player.play([unit("a", "one")])
  await settle()
  expect(fetchAudio).toHaveBeenCalledTimes(2)
  expect(audios.map(a => a.text)).toEqual(["one"])
})

it("等待合成时每 500ms 发出整秒 synth，开始播放后停止", async () => {
  vi.useFakeTimers()
  try {
    let release!: () => void
    const { player, events, of } = setup(() => new Promise<ArrayBuffer>(r => (release = () => r(encode("slow")))))
    player.play([unit("a", "slow")])
    expect(events).toEqual([{ type: "synth", id: "a", seconds: 0 }])
    await vi.advanceTimersByTimeAsync(1600)
    expect(of("synth").map(e => (e as { seconds: number }).seconds)).toEqual([0, 0, 1, 1])
    release()
    await vi.advanceTimersByTimeAsync(0)
    expect(of("start")).toEqual([{ type: "start", id: "a" }])
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(2000)
    expect(of("synth")).toHaveLength(4)
  } finally {
    vi.clearAllTimers()
    vi.useRealTimers()
  }
})

it("stop() 后不再发出 synth 心跳", async () => {
  vi.useFakeTimers()
  try {
    const { player, of } = setup(() => new Promise<ArrayBuffer>(() => {}))
    player.play([unit("a", "slow")])
    player.stop()
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(2000)
    expect(of("synth")).toHaveLength(1)
  } finally {
    vi.clearAllTimers()
    vi.useRealTimers()
  }
})

it("playText 使用 id 为 selection 的单元", async () => {
  const { player, audios, ids } = setup()
  player.playText("hello world")
  await settle()
  expect(player.queue).toEqual([{ id: "selection", text: "hello world" }])
  expect(player.currentId).toBe("selection")
  expect(ids("start")).toEqual(["selection"])
  expect(audios[0].text).toBe("hello world")
})

it("playText 会打断当前播放", async () => {
  const { player, audios } = setup()
  player.play([unit("a", "one"), unit("b", "two")])
  await settle()
  player.playText("picked")
  await settle()
  expect(audios[0].stopped).toBe(true)
  expect(player.currentId).toBe("selection")
  expect(audios.map(a => a.text)).toEqual(["one", "picked"])
})

it("createAudio 抛错或 play 抛错的单元被跳过", async () => {
  const played: string[] = []
  let created = 0
  const events: PlayerEvent[] = []
  const player = new ReadingPlayer({
    fetchAudio: async text => encode(text),
    createAudio: buf => {
      created += 1
      if (created === 1) throw new Error("decode")
      const text = decode(buf)
      return {
        play: async () => {
          played.push(text)
          if (text === "two") throw new Error("blocked")
        },
        stop: () => {},
      }
    },
  })
  player.subscribe(e => events.push(e))
  player.play([unit("a", "one"), unit("b", "two"), unit("c", "three")])
  await settle()
  expect(played).toEqual(["two", "three"])
  expect(events.filter(e => e.type === "error").map(e => (e as { id: string }).id)).toEqual(["a"])
  expect(events.filter(e => e.type === "end")).toHaveLength(1)
})

it("unsubscribe 后不再收到事件，监听器抛错不影响播放", async () => {
  const { player, audios } = setup()
  const seen: PlayerEvent[] = []
  const unsub = player.subscribe(e => {
    seen.push(e)
    throw new Error("listener boom")
  })
  player.play([unit("a", "one")])
  await settle()
  expect(seen.length).toBeGreaterThan(0)
  unsub()
  audios[0].end()
  await settle()
  expect(player.playing).toBe(false)
  expect(seen.some(e => e.type === "end")).toBe(false)
})
