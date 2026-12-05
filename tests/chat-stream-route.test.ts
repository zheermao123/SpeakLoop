import { mkdtempSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const seen = vi.hoisted(
  () => [] as { system: string; messages: { role: string; content: string }[] }[]
)

vi.mock("@/lib/providers/chat/openai-compatible", async () => {
  const { FakeChatProvider } = await import("./fixtures/fake-providers")
  class RecordingProvider extends FakeChatProvider {
    async chat(system: string, messages: { role: "user" | "assistant"; content: string }[]) {
      seen.push({ system, messages })
      return super.chat(system, messages)
    }
  }
  return { OpenAICompatibleChatProvider: RecordingProvider }
})

beforeEach(() => {
  process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), "sl-test-"))
  process.env.CHAT_PROVIDER = "openai-compatible"
  process.env.CHAT_BASE_URL = "http://test.local"
  process.env.CHAT_API_KEY = "test-key"
  process.env.CHAT_MODEL = "test-model"
  seen.length = 0
})

async function post(messages: { role: string; content: string }[]) {
  const { POST } = await import("@/app/api/chat/stream/route")
  const req = new Request("http://localhost/api/chat/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scenarioId: "builtin-interview", messages }),
  })
  return POST(req as unknown as NextRequest)
}

async function events(res: Response) {
  const text = await new Response(res.body).text()
  return text
    .split("\n\n")
    .filter(f => f.trim().startsWith("data:"))
    .map(f => JSON.parse(f.trim().slice(5)))
}

it("第二轮对话：分句/消毒增量/done 三类事件齐备", async () => {
  const res = await post([
    { role: "user", content: "hi" },
    { role: "assistant", content: "hello" },
    { role: "user", content: "second" },
  ])
  expect(res.headers.get("content-type")).toContain("text/event-stream")
  const evs = await events(res)
  const sentences = evs.filter(e => e.type === "sentence").map(e => e.text)
  const done = evs.find(e => e.type === "done")
  expect(sentences).toEqual(["That sounds good.", "Could you tell me more about it?"])
  expect(done.goalsDone).toEqual([0])
  expect(done.reply).toBe("That sounds good. Could you tell me more about it?")
})

it("delta 拼接等于 done.reply 且全程无标记泄漏", async () => {
  const res = await post([
    { role: "user", content: "hi" },
    { role: "assistant", content: "hello" },
    { role: "user", content: "second" },
  ])
  const evs = await events(res)
  const joined = evs.filter(e => e.type === "delta").map(e => e.text).join("")
  expect(joined.trim()).toBe(evs.find(e => e.type === "done").reply)
  expect(JSON.stringify(evs)).not.toContain("GOAL_DONE")
})

it("场景不存在返回 404", async () => {
  const { POST } = await import("@/app/api/chat/stream/route")
  const req = new Request("http://localhost/api/chat/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scenarioId: "nope", messages: [] }),
  })
  expect((await POST(req as unknown as NextRequest)).status).toBe(404)
})

it("长对话：调用 LLM 前裁剪为前2条+最近18条", async () => {
  const messages = Array.from({ length: 25 }, (_, i) => ({
    role: i % 2 ? "assistant" : "user",
    content: `m${i}`,
  }))
  const res = await post(messages)
  await res.text()
  expect(seen).toHaveLength(1)
  const passed = seen[0].messages
  expect(passed).toHaveLength(20)
  expect(passed[0]).toEqual({ role: "user", content: "m0" })
  expect(passed[1]).toEqual({ role: "assistant", content: "m1" })
  expect(passed[2]).toEqual({ role: "assistant", content: "m7" })
  expect(passed[19]).toEqual({ role: "user", content: "m24" })
})

it("消息数在窗口内时原样传给 LLM", async () => {
  const messages = [
    { role: "user", content: "hi" },
    { role: "assistant", content: "hello" },
    { role: "user", content: "second" },
  ]
  const res = await post(messages)
  await res.text()
  expect(seen).toHaveLength(1)
  expect(seen[0].messages).toEqual(messages)
})
