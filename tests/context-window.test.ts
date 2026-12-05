import { expect, it } from "vitest"
import { trimContext } from "@/lib/context-window"

const msgs = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `m${i}` }))

it("空输入返回空数组", () => {
  expect(trimContext([])).toEqual([])
})

it("消息数不超过窗口时原样返回", () => {
  const m = msgs(20)
  expect(trimContext(m)).toEqual(m)
})

it("长对话保留前2条与最近18条", () => {
  const m = msgs(30)
  const out = trimContext(m)
  expect(out).toHaveLength(20)
  expect(out[0]).toEqual(m[0])
  expect(out[1]).toEqual(m[1])
  expect(out.slice(2)).toEqual(m.slice(12))
})

it("keepFirst 与 recent 可覆盖默认值", () => {
  const m = msgs(10)
  const out = trimContext(m, { keepFirst: 1, recent: 3 })
  expect(out.map(x => x.content)).toEqual(["m0", "m7", "m8", "m9"])
})

it("保留窗口与最近窗口重叠时返回原数组", () => {
  const m = msgs(5)
  expect(trimContext(m, { keepFirst: 3, recent: 4 })).toEqual(m)
})

it("非空输入永不返回空数组", () => {
  const m = msgs(4)
  expect(trimContext(m, { keepFirst: 0, recent: 0 })).toEqual(m)
})

it("不修改原数组且保持消息顺序", () => {
  const m = msgs(25)
  const snapshot = msgs(25)
  const out = trimContext(m)
  expect(m).toEqual(snapshot)
  expect(out.map(x => x.content)).toEqual([...snapshot.slice(0, 2).map(x => x.content), ...snapshot.slice(7).map(x => x.content)])
})
