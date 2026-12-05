import { mkdtempSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const CHAT_ENV_KEYS = ["CHAT_PROVIDER", "CHAT_BASE_URL", "CHAT_API_KEY", "CHAT_MODEL", "TTS_PROVIDER", "TTS_BASE_URL", "STT_PROVIDER", "STT_BASE_URL"] as const

beforeEach(() => {
  process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), "sl-test-"))
  for (const k of CHAT_ENV_KEYS) delete process.env[k]
})

async function postTts(body: unknown) {
  const { POST } = await import("@/app/api/tts/route")
  const req = new Request("http://localhost/api/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  return POST(req as unknown as NextRequest)
}

async function postChat(body: unknown) {
  const { POST } = await import("@/app/api/chat/route")
  const req = new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  return POST(req as unknown as NextRequest)
}

async function postStream(body: unknown) {
  const { POST } = await import("@/app/api/chat/stream/route")
  const req = new Request("http://localhost/api/chat/stream", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  return POST(req as unknown as NextRequest)
}

async function postStt(form: FormData) {
  const { POST } = await import("@/app/api/stt/route")
  const req = new Request("http://localhost/api/stt", { method: "POST", body: form })
  return POST(req as unknown as NextRequest)
}

async function events(res: Response) {
  const text = await new Response(res.body).text()
  return text
    .split("\n\n")
    .filter(f => f.trim().startsWith("data:"))
    .map(f => JSON.parse(f.trim().slice(5)))
}

it("tts：非法 body 返回 400", async () => {
  expect((await postTts({})).status).toBe(400)
  expect((await postTts({ text: "" })).status).toBe(400)
  expect((await postTts({ text: 123 })).status).toBe(400)
  expect((await postTts({ text: "hi", speaker: 1 })).status).toBe(400)
})

it("tts：provider 错误包装为 500 JSON", async () => {
  process.env.TTS_PROVIDER = "no-such-provider"
  const res = await postTts({ text: "hi" })
  expect(res.status).toBe(500)
  const j = await res.json()
  expect(j.error).toBeTruthy()
})

it("tts：qwen3-local 成功路径透传 instruct 并写缓存", async () => {
  const bodies: unknown[] = []
  const fetchMock = vi.fn(async (_u: unknown, i?: RequestInit) => {
    bodies.push(JSON.parse(String(i?.body)))
    return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) } as unknown as Response
  })
  vi.stubGlobal("fetch", fetchMock)
  try {
    const res = await postTts({ text: "你好", speaker: "Serena", instruct: "温柔" })
    expect(res.status).toBe(200)
    expect(res.headers.get("X-TTS-Cache")).toBe("miss")
    expect(bodies[0]).toEqual({ text: "你好", speaker: "Serena", instruct: "温柔" })
    const res2 = await postTts({ text: "你好", speaker: "Serena", instruct: "温柔" })
    expect(res2.headers.get("X-TTS-Cache")).toBe("hit")
    expect(fetchMock).toHaveBeenCalledTimes(1)
  } finally {
    vi.unstubAllGlobals()
  }
})

it("chat：非法 body 返回 400", async () => {
  expect((await postChat({})).status).toBe(400)
  expect((await postChat({ scenarioId: "builtin-interview", messages: "x" })).status).toBe(400)
  expect((await postChat({ scenarioId: "builtin-interview", messages: [{ role: "system", content: "x" }] })).status).toBe(400)
  expect((await postChat({ scenarioId: "builtin-interview", messages: [{ role: "user" }] })).status).toBe(400)
  expect((await postChat({ scenarioId: "builtin-interview", messages: [], mode: "translate" })).status).toBe(400)
})

it("chat：场景不存在 404，LLM 失败 502", async () => {
  const notFound = await postChat({ scenarioId: "nope", messages: [] })
  expect(notFound.status).toBe(404)
  const res = await postChat({ scenarioId: "builtin-interview", messages: [{ role: "user", content: "hi" }] })
  expect(res.status).toBe(502)
  expect(await res.json()).toEqual({ error: "对话服务暂时不可用" })
})

it("chat-stream：非法 body 返回 400，场景不存在 404", async () => {
  expect((await postStream({})).status).toBe(400)
  expect((await postStream({ scenarioId: "builtin-interview", messages: [{ role: "tool", content: "x" }] })).status).toBe(400)
  expect((await postStream({ scenarioId: "nope", messages: [] })).status).toBe(404)
})

it("chat-stream：LLM 失败通过 SSE error 事件返回统一文案", async () => {
  const res = await postStream({ scenarioId: "builtin-interview", messages: [{ role: "user", content: "hi" }] })
  expect(res.headers.get("content-type")).toContain("text/event-stream")
  const evs = await events(res)
  expect(evs).toEqual([{ type: "error", message: "对话服务暂时不可用" }])
})

it("stt：缺少字段返回 400", async () => {
  expect((await postStt(new FormData())).status).toBe(400)
  const noAudio = new FormData()
  noAudio.set("sessionId", "s1")
  expect((await postStt(noAudio)).status).toBe(400)
})

it("stt：超过 25MB 返回 413", async () => {
  const form = new FormData()
  form.set("sessionId", "s1")
  form.set("audio", new Blob([new Uint8Array(25 * 1024 * 1024 + 1)]))
  const res = await postStt(form)
  expect(res.status).toBe(413)
  expect((await res.json()).error).toContain("25MB")
})

it("stt：转写失败返回 500 JSON", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => {
    throw new Error("connection refused")
  }))
  try {
    const form = new FormData()
    form.set("sessionId", "s1")
    form.set("audio", new Blob([new Uint8Array(4)]))
    const res = await postStt(form)
    expect(res.status).toBe(500)
    const j = await res.json()
    expect(j.error).toBeTruthy()
  } finally {
    vi.unstubAllGlobals()
  }
})

it("stt：成功路径 sttProvider 来自配置而非原始 env", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ text: "ok" }) }) as unknown as Response))
  try {
    const form = new FormData()
    form.set("sessionId", "s1")
    form.set("audio", new Blob([new Uint8Array(4)]))
    const res = await postStt(form)
    expect(res.status).toBe(200)
    expect((await res.json()).sttProvider).toBe("qwen3-local")
  } finally {
    vi.unstubAllGlobals()
  }
})
