import { mkdtempSync, readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { beforeEach, expect, it } from "vitest"
import { read, update } from "@/lib/store/json-store"

beforeEach(() => {
  process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), "sl-test-"))
})

it("read 空集合返回 []", async () => {
  expect(await read("vocab")).toEqual([])
})

it("update 持久化且为合法 JSON", async () => {
  await update("vocab", d => [...d, { id: "a" }])
  const raw = readFileSync(path.join(process.env.DATA_DIR!, "vocab.json"), "utf-8")
  expect(JSON.parse(raw)).toEqual([{ id: "a" }])
  expect(await read("vocab")).toEqual([{ id: "a" }])
})

it("并发 update 串行执行，无丢失", async () => {
  await update<{ id: string; v: number }>("vocab", d => [...d, { id: "a", v: 0 }])
  await Promise.all(
    Array.from({ length: 10 }, () =>
      update<{ id: string; v: number }>("vocab", d => d.map(x => ({ ...x, v: x.v + 1 }))))
  )
  expect((await read<{ id: string; v: number }>("vocab"))[0].v).toBe(10)
})

it("dictionary 超过 500 条时按 createdAt 保留最新 500 条", async () => {
  const entries = Array.from({ length: 600 }, (_, i) => ({
    word: `w${i}`,
    phonetic: "",
    pos: "",
    meaning: "",
    example: "",
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
  }))
  const out = await update("dictionary", () => entries)
  expect(out).toHaveLength(500)
  const stored = await read<{ word: string }>("dictionary")
  expect(stored).toHaveLength(500)
  expect(stored[0].word).toBe("w100")
  expect(stored[499].word).toBe("w599")
})

it("translations 超过 500 条时同样封顶", async () => {
  const entries = Array.from({ length: 501 }, (_, i) => ({
    text: `t${i}`,
    translation: `译${i}`,
    version: 2,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
  }))
  await update("translations", () => entries)
  const stored = await read<{ text: string }>("translations")
  expect(stored).toHaveLength(500)
  expect(stored[0].text).toBe("t1")
})

it("条目缺 createdAt 时保留末尾 500 条", async () => {
  const entries = Array.from({ length: 600 }, (_, i) => ({ word: `w${i}` }))
  await update<{ word: string }>("dictionary", () => entries)
  const stored = await read<{ word: string }>("dictionary")
  expect(stored).toHaveLength(500)
  expect(stored[0].word).toBe("w100")
})

it("普通集合不受上限影响", async () => {
  const words = Array.from({ length: 600 }, (_, i) => ({ id: `w${i}` }))
  await update<{ id: string }>("vocab", () => words)
  expect(await read<{ id: string }>("vocab")).toHaveLength(600)
})
