import { mkdtempSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { beforeEach, expect, it } from "vitest"
import { NextRequest } from "next/server"

beforeEach(() => {
  process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), "sl-set-"))
  for (const k of ["CHAT_PROVIDER", "CHAT_BASE_URL", "CHAT_API_KEY", "CHAT_MODEL", "STT_API_KEY", "STT_MODEL", "TTS_API_KEY", "TTS_MODEL"]) delete process.env[k]
})

async function get() {
  const { GET } = await import("@/app/api/settings/route")
  return GET()
}

async function put(body: unknown) {
  const { PUT } = await import("@/app/api/settings/route")
  const req = new Request("http://localhost/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  return PUT(req as unknown as NextRequest)
}

it("GET 默认脱敏：无 Key 时 configured=false", async () => {
  const r = await get()
  const j = await r.json()
  expect(j.chat.apiKey).toEqual({ configured: false, tail: "" })
  expect(j.tts.speaker).toBe("Aiden")
})

it("PUT 保存并回显脱敏", async () => {
  const r = await put({ chat: { baseUrl: "https://api.x.com", apiKey: "sk-abcd9999", model: "m" }, tts: { speaker: "Ryan" } })
  const j = await r.json()
  expect(j.chat.apiKey).toEqual({ configured: true, tail: "9999" })
  expect(j.tts.speaker).toBe("Ryan")
  expect(JSON.stringify(j)).not.toContain("sk-abcd9999")
})

it("PUT apiKey 留空保持原值", async () => {
  await put({ chat: { baseUrl: "https://api.x.com", apiKey: "sk-keep123", model: "m" } })
  const r = await put({ chat: { model: "m2", apiKey: "" } })
  const j = await r.json()
  expect(j.chat.model).toBe("m2")
  expect(j.chat.apiKey).toEqual({ configured: true, tail: "p123" })
})

it("非法 provider 返回 400", async () => {
  const r = await put({ chat: { provider: "gpt4all" } })
  expect(r.status).toBe(400)
  expect((await r.json()).error).toBeTruthy()
})

it("GET 默认脱敏：stt/tts 密钥未配置且 model 为空", async () => {
  const j = await (await get()).json()
  expect(j.stt).toEqual({
    provider: "qwen3-local",
    baseUrl: "http://127.0.0.1:8100",
    apiKey: { configured: false, tail: "" },
    model: "",
  })
  expect(j.tts.apiKey).toEqual({ configured: false, tail: "" })
  expect(j.tts.model).toBe("")
  expect(j.tts.speaker).toBe("Aiden")
})

it("PUT 保存 stt/tts 云配置并回显脱敏", async () => {
  const r = await put({
    stt: { provider: "openai-compatible", baseUrl: "https://api.x.com/v1", apiKey: "sk-stt8888", model: "whisper-1" },
    tts: { provider: "openai-compatible", baseUrl: "https://api.x.com/v1", apiKey: "sk-tts7777", model: "tts-1" },
  })
  expect(r.status).toBe(200)
  const j = await r.json()
  expect(j.stt.provider).toBe("openai-compatible")
  expect(j.stt.apiKey).toEqual({ configured: true, tail: "8888" })
  expect(j.stt.model).toBe("whisper-1")
  expect(j.tts.provider).toBe("openai-compatible")
  expect(j.tts.apiKey).toEqual({ configured: true, tail: "7777" })
  expect(j.tts.model).toBe("tts-1")
  expect(JSON.stringify(j)).not.toContain("sk-stt8888")
  expect(JSON.stringify(j)).not.toContain("sk-tts7777")
})

it("PUT stt/tts apiKey 留空保持原值", async () => {
  await put({ stt: { apiKey: "sk-keep1111", model: "whisper-1" }, tts: { apiKey: "sk-keep2222", model: "tts-1" } })
  const j = await (await put({ stt: { model: "whisper-2", apiKey: "" }, tts: { model: "tts-2", apiKey: "" } })).json()
  expect(j.stt.model).toBe("whisper-2")
  expect(j.stt.apiKey).toEqual({ configured: true, tail: "1111" })
  expect(j.tts.model).toBe("tts-2")
  expect(j.tts.apiKey).toEqual({ configured: true, tail: "2222" })
})

it("stt/tts 非法 provider 返回 400", async () => {
  expect((await put({ stt: { provider: "foo" } })).status).toBe(400)
  expect((await put({ tts: { provider: "bar" } })).status).toBe(400)
})

it("stt/tts 非法 baseUrl 返回 400", async () => {
  expect((await put({ stt: { baseUrl: "ftp://x" } })).status).toBe(400)
  expect((await put({ tts: { baseUrl: "nope" } })).status).toBe(400)
})
