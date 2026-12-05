import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

function freshTypes() {
  vi.resetModules()
  return import("@/lib/providers/types")
}

const KEYS = [
  "CHAT_PROVIDER", "CHAT_BASE_URL", "CHAT_API_KEY", "CHAT_MODEL",
  "STT_PROVIDER", "STT_BASE_URL", "STT_API_KEY", "STT_MODEL",
  "TTS_PROVIDER", "TTS_BASE_URL", "TTS_SPEAKER", "TTS_API_KEY", "TTS_MODEL", "TTS_INSTRUCT",
] as const

beforeEach(() => {
  vi.resetModules()
  for (const k of KEYS) delete process.env[k]
  process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), "sl-fac-"))
})

afterEach(() => {
  rmSync(process.env.DATA_DIR!, { recursive: true, force: true })
  for (const k of KEYS) delete process.env[k]
})

it("qwen3-local 分流", async () => {
  process.env.STT_PROVIDER = "qwen3-local"
  process.env.TTS_PROVIDER = "qwen3-local"
  const { getSTT, getTTS } = await freshTypes()
  expect((await getSTT()).constructor.name).toBe("Qwen3LocalStt")
  expect((await getTTS()).constructor.name).toBe("Qwen3LocalTts")
})

it("openai-compatible 完整 env 分流", async () => {
  process.env.CHAT_PROVIDER = "openai-compatible"
  process.env.CHAT_BASE_URL = "https://api.example.com/v1"
  process.env.CHAT_API_KEY = "sk-x"
  process.env.CHAT_MODEL = "m1"
  const { getChat } = await freshTypes()
  expect((await getChat()).constructor.name).toBe("OpenAICompatibleChatProvider")
})

it("openai-compatible STT/TTS 分流并携带 apiKey/model", async () => {
  process.env.STT_PROVIDER = "openai-compatible"
  process.env.STT_BASE_URL = "https://api.example.com/v1"
  process.env.STT_API_KEY = "sk-stt"
  process.env.STT_MODEL = "whisper-1"
  process.env.TTS_PROVIDER = "openai-compatible"
  process.env.TTS_BASE_URL = "https://api.example.com/v1"
  process.env.TTS_API_KEY = "sk-tts"
  process.env.TTS_MODEL = "tts-1"
  const { getSTT, getTTS } = await freshTypes()
  const stt = await getSTT()
  expect(stt.constructor.name).toBe("OpenAICompatibleStt")
  expect((stt as unknown as { cfg: { apiKey: string; model: string } }).cfg).toMatchObject({ apiKey: "sk-stt", model: "whisper-1" })
  const tts = await getTTS()
  expect(tts.constructor.name).toBe("OpenAICompatibleTts")
  expect((tts as unknown as { cfg: { apiKey: string; model: string; speaker: string } }).cfg).toMatchObject({
    apiKey: "sk-tts",
    model: "tts-1",
    speaker: "Aiden",
  })
})

it("openai-compatible STT/TTS 缺 Model 拒绝", async () => {
  process.env.STT_PROVIDER = "openai-compatible"
  process.env.STT_BASE_URL = "https://api.example.com/v1"
  process.env.TTS_PROVIDER = "openai-compatible"
  process.env.TTS_BASE_URL = "https://api.example.com/v1"
  const { getSTT, getTTS } = await freshTypes()
  await expect(getSTT()).rejects.toThrow("Model")
  await expect(getTTS()).rejects.toThrow("Model")
  process.env.STT_MODEL = "whisper-1"
  process.env.TTS_MODEL = "tts-1"
  expect((await getSTT()).constructor.name).toBe("OpenAICompatibleStt")
  expect((await getTTS()).constructor.name).toBe("OpenAICompatibleTts")
})

it("openai-compatible：缺 model 拒绝、缺 apiKey 可通过", async () => {
  process.env.CHAT_PROVIDER = "openai-compatible"
  process.env.CHAT_BASE_URL = "https://api.example.com/v1"
  const { getChat } = await freshTypes()
  await expect(getChat()).rejects.toThrow("CHAT_MODEL")
  process.env.CHAT_MODEL = "m1"
  expect((await getChat()).constructor.name).toBe("OpenAICompatibleChatProvider")
})

it("存储层覆盖 env：工厂读取设置页配置", async () => {
  process.env.STT_PROVIDER = "qwen3-local"
  process.env.STT_BASE_URL = "http://127.0.0.1:9999"
  writeFileSync(path.join(process.env.DATA_DIR!, "config.json"), JSON.stringify({ stt: { baseUrl: "http://127.0.0.1:8100" } }))
  const { getSTT } = await freshTypes()
  const stt = await getSTT()
  expect((stt as unknown as { baseUrl: string }).baseUrl).toBe("http://127.0.0.1:8100")
})

it("未知 provider 抛出配置指引", async () => {
  process.env.STT_PROVIDER = "foo"
  process.env.CHAT_PROVIDER = "bar"
  process.env.TTS_PROVIDER = "baz"
  const { getSTT, getChat, getTTS } = await freshTypes()
  await expect(getSTT()).rejects.toThrow("qwen3-local")
  await expect(getSTT()).rejects.toThrow("openai-compatible")
  await expect(getChat()).rejects.toThrow("openai-compatible")
  await expect(getTTS()).rejects.toThrow("qwen3-local")
  await expect(getTTS()).rejects.toThrow("openai-compatible")
})
