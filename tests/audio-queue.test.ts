import { expect, it, vi } from "vitest"
import { AudioQueue } from "@/lib/audio-queue"

const ab = (n: number) => {
  const b = new ArrayBuffer(1)
  new Uint8Array(b)[0] = n
  return b
}

it("顺序播放且互不重叠", async () => {
  const order: number[] = []
  const q = new AudioQueue(async buf => {
    order.push(new Uint8Array(buf)[0])
    await new Promise(r => setTimeout(r, 5))
  })
  q.enqueue(async () => ab(1))
  q.enqueue(async () => ab(2))
  q.enqueue(async () => ab(3))
  await q.idle
  expect(order).toEqual([1, 2, 3])
})

it("获取失败跳过不断链", async () => {
  const played: number[] = []
  const q = new AudioQueue(async buf => {
    played.push(new Uint8Array(buf)[0])
  })
  q.enqueue(async () => {
    throw new Error("net")
  })
  q.enqueue(async () => ab(9))
  await q.idle
  expect(played).toEqual([9])
})

it("空 buffer 与播放失败均被吞掉", async () => {
  const played: number[] = []
  const q = new AudioQueue(async buf => {
    const n = new Uint8Array(buf)[0]
    if (n === 1) throw new Error("blocked")
    played.push(n)
  })
  q.enqueue(async () => new ArrayBuffer(0))
  q.enqueue(async () => ab(1))
  q.enqueue(async () => ab(2))
  await q.idle
  expect(played).toEqual([2])
})

it("播放挂死时超时兜底，链继续（防队列冻结）", async () => {
  vi.useFakeTimers()
  const played: number[] = []
  const q = new AudioQueue(buf => {
    const n = new Uint8Array(buf)[0]
    played.push(n)
    return n === 1 ? new Promise<void>(() => {}) : Promise.resolve()
  })
  q.enqueue(async () => ab(1), { timeoutMs: 5000 })
  q.enqueue(async () => ab(2))
  await vi.advanceTimersByTimeAsync(5000)
  await q.idle
  expect(played).toEqual([1, 2])
  vi.useRealTimers()
})

it("fetchAudio 同步抛错链不死（防静默失效）", async () => {
  const played: number[] = []
  const q = new AudioQueue(async buf => {
    played.push(new Uint8Array(buf)[0])
  })
  q.enqueue((() => {
    throw new Error("sync boom")
  }) as () => Promise<ArrayBuffer | null>)
  q.enqueue(async () => ab(7))
  await q.idle
  expect(played).toEqual([7])
})

const tick = () => new Promise(r => setTimeout(r, 0))

function deferred<T>() {
  let resolve!: (v: T) => void
  const promise = new Promise<T>(res => {
    resolve = res
  })
  return { promise, resolve }
}

it("每项钩子按序触发：合成开始→合成完成→播放开始→结算", async () => {
  const events: string[] = []
  const q = new AudioQueue(() => Promise.resolve())
  q.enqueue(() => Promise.resolve(ab(1)), {
    onSynthStart: () => events.push("synth-start"),
    onSynthDone: () => events.push("synth-done"),
    onPlayStart: () => events.push("play-start"),
    onSettle: () => events.push("settle"),
  })
  await q.idle
  expect(events).toEqual(["synth-start", "synth-done", "play-start", "settle"])
})

it("合成先行：第 2 项在第 1 项播放期间已开始合成", async () => {
  const playGate = deferred<void>()
  const synthGate = deferred<ArrayBuffer>()
  const events: string[] = []
  const q = new AudioQueue(() => playGate.promise)
  q.enqueue(() => Promise.resolve(ab(1)), { onPlayStart: () => events.push("play1") })
  q.enqueue(() => synthGate.promise, { onSynthStart: () => events.push("synth2") })
  await tick()
  expect(events).toContain("play1")
  expect(events).toContain("synth2")
  expect(q.pending).toBe(1)
  synthGate.resolve(ab(2))
  playGate.resolve()
  await q.idle
})

it("播放保持 FIFO：第 2 项合成完毕也不越位播放", async () => {
  const playGate = deferred<void>()
  const synthGate = deferred<ArrayBuffer>()
  const played: number[] = []
  const q = new AudioQueue(buf => {
    played.push(new Uint8Array(buf)[0])
    return playGate.promise
  })
  q.enqueue(() => synthGate.promise)
  q.enqueue(() => Promise.resolve(ab(2)))
  await tick()
  expect(played).toEqual([])
  expect(q.pending).toBe(2)
  synthGate.resolve(ab(1))
  await tick()
  expect(played).toEqual([1])
  playGate.resolve()
  await q.idle
  expect(played).toEqual([1, 2])
})

it("stop 中断当前播放并丢弃未播项：每项恰好结算一次", async () => {
  const playGate = deferred<void>()
  const settles: string[] = []
  const played: number[] = []
  const q = new AudioQueue(buf => {
    played.push(new Uint8Array(buf)[0])
    return playGate.promise
  })
  q.enqueue(() => Promise.resolve(ab(1)), { onSettle: () => settles.push("a") })
  q.enqueue(() => Promise.resolve(ab(2)), { onSettle: () => settles.push("b") })
  await tick()
  expect(q.pending).toBe(1)
  q.stop()
  expect(q.pending).toBe(0)
  expect(settles.filter(s => s === "a")).toHaveLength(1)
  expect(settles.filter(s => s === "b")).toHaveLength(1)
  await q.idle
  expect(played).toEqual([1])
  playGate.resolve()
})

it("stop 在合成期间调用：不再合成完成回调，仍然恰好结算一次", async () => {
  const synthGate = deferred<ArrayBuffer>()
  const events: string[] = []
  const q = new AudioQueue(() => Promise.resolve())
  q.enqueue(() => synthGate.promise, {
    onSynthDone: () => events.push("done"),
    onPlayStart: () => events.push("play"),
    onSettle: () => events.push("settle"),
  })
  q.stop()
  expect(events).toEqual(["settle"])
  synthGate.resolve(ab(1))
  await tick()
  expect(events).toEqual(["settle"])
  await q.idle
})

it("clear 保留当前播放并丢弃未播项，播完不再续播", async () => {
  const playGate = deferred<void>()
  const events: string[] = []
  const q = new AudioQueue(buf => {
    events.push(`play${new Uint8Array(buf)[0]}`)
    return playGate.promise
  })
  q.enqueue(() => Promise.resolve(ab(1)), { onSettle: () => events.push("settle1") })
  q.enqueue(() => Promise.resolve(ab(2)), { onSettle: () => events.push("settle2") })
  q.enqueue(() => Promise.resolve(ab(3)), { onSettle: () => events.push("settle3") })
  await tick()
  expect(events).toEqual(["play1"])
  q.clear()
  expect(q.pending).toBe(0)
  expect(events).toContain("settle2")
  expect(events).toContain("settle3")
  playGate.resolve()
  await q.idle
  expect(events.filter(e => e.startsWith("play"))).toEqual(["play1"])
})

it("pending 只计未开播项，播完归零", async () => {
  const playGate = deferred<void>()
  const synthGate = deferred<ArrayBuffer>()
  const q = new AudioQueue(() => playGate.promise)
  q.enqueue(() => Promise.resolve(ab(1)))
  q.enqueue(() => synthGate.promise)
  await tick()
  expect(q.pending).toBe(1)
  synthGate.resolve(ab(2))
  await tick()
  expect(q.pending).toBe(1)
  playGate.resolve()
  await tick()
  await q.idle
  expect(q.pending).toBe(0)
})

it("stop 后队列可复用，新入队项正常播放", async () => {
  const played: number[] = []
  const q = new AudioQueue(async buf => {
    played.push(new Uint8Array(buf)[0])
  })
  q.enqueue(() => Promise.resolve(ab(1)), { onSettle: () => played.push(0) })
  q.stop()
  q.enqueue(() => Promise.resolve(ab(5)))
  await q.idle
  expect(played).toEqual([0, 5])
  expect(q.pending).toBe(0)
})

it("合成失败与空 buffer：不触发播放，恰好结算一次", async () => {
  const events: string[] = []
  const q = new AudioQueue(() => Promise.resolve())
  q.enqueue(() => Promise.reject(new Error("net")), { onSettle: () => events.push("fail") })
  q.enqueue(() => Promise.resolve(new ArrayBuffer(0)), { onSettle: () => events.push("empty") })
  q.enqueue(() => Promise.resolve(ab(1)), { onSettle: () => events.push("ok") })
  await q.idle
  expect(events).toEqual(["fail", "empty", "ok"])
})

it("play 回调同步抛错：该项结算且队列继续", async () => {
  const played: number[] = []
  const q = new AudioQueue(buf => {
    if (new Uint8Array(buf)[0] === 1) throw new Error("boom")
    played.push(new Uint8Array(buf)[0])
    return Promise.resolve()
  })
  q.enqueue(() => Promise.resolve(ab(1)))
  q.enqueue(() => Promise.resolve(ab(2)))
  await q.idle
  expect(played).toEqual([2])
  expect(q.pending).toBe(0)
})

it("快速连发 enqueue/stop/clear 不泄漏：全部恰好结算一次", async () => {
  const settles: number[] = []
  const q = new AudioQueue(() => new Promise<void>(() => {}))
  q.enqueue(() => Promise.resolve(ab(1)), { onSettle: () => settles.push(1) })
  q.enqueue(() => Promise.resolve(ab(2)), { onSettle: () => settles.push(2) })
  q.clear()
  q.enqueue(() => Promise.resolve(ab(3)), { onSettle: () => settles.push(3) })
  q.stop()
  q.enqueue(() => Promise.resolve(ab(4)), { onSettle: () => settles.push(4), timeoutMs: 5 })
  await q.idle
  expect(settles.sort()).toEqual([1, 2, 3, 4])
  expect(q.pending).toBe(0)
})
