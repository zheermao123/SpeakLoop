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
  const { POST } = await import("@/app/api/chat/route")
  const req = new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scenarioId: "builtin-interview", messages }),
  })
  return POST(req as unknown as NextRequest)
}

it("非流式路由调用 LLM 前裁剪为前2条+最近18条", async () => {
  const messages = Array.from({ length: 25 }, (_, i) => ({
    role: i % 2 ? "assistant" : "user",
    content: `m${i}`,
  }))
  const res = await post(messages)
  expect(res.status).toBe(200)
  expect(seen).toHaveLength(1)
  expect(seen[0].messages).toHaveLength(20)
  expect(seen[0].messages[0].content).toBe("m0")
  expect(seen[0].messages[2].content).toBe("m7")
})

it("消息数在窗口内时原样传给 LLM", async () => {
  const messages = [
    { role: "user", content: "hi" },
    { role: "assistant", content: "hello" },
    { role: "user", content: "second" },
  ]
  const res = await post(messages)
  expect(res.status).toBe(200)
  expect(seen).toHaveLength(1)
  expect(seen[0].messages).toEqual(messages)
})
