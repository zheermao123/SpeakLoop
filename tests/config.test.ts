import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

const KEYS = [
  "CHAT_PROVIDER", "CHAT_BASE_URL", "CHAT_API_KEY", "CHAT_MODEL",
  "STT_PROVIDER", "STT_BASE_URL", "STT_API_KEY", "STT_MODEL",
  "TTS_PROVIDER", "TTS_BASE_URL", "TTS_SPEAKER", "TTS_API_KEY", "TTS_MODEL", "TTS_INSTRUCT",
  "OCR_PROVIDER", "OCR_BASE_URL",
] as const

beforeEach(() => {
  vi.resetModules()
  for (const k of KEYS) delete process.env[k]
  process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), "sl-cfg-"))
})
afterEach(() => {
  rmSync(process.env.DATA_DIR!, { recursive: true, force: true })
  for (const k of KEYS) delete process.env[k]
})

it("无 env 无存储：返回默认值", async () => {
  const { resolveConfig } = await import("@/lib/config")
  const cfg = await resolveConfig()
  expect(cfg.chat.provider).toBe("openai-compatible")
  expect(cfg.stt.baseUrl).toBe("http://127.0.0.1:8100")
  expect(cfg.tts.speaker).toBe("Aiden")
  expect(cfg.ocr).toEqual({ provider: "rapidocr-local", baseUrl: "http://127.0.0.1:8102" })
})

it("语音配置默认 qwen3-local 且密钥与模型为空", async () => {
  const { resolveConfig } = await import("@/lib/config")
  const cfg = await resolveConfig()
  expect(cfg.stt).toEqual({ provider: "qwen3-local", baseUrl: "http://127.0.0.1:8100", apiKey: "", model: "" })
  expect(cfg.tts).toEqual({
    provider: "qwen3-local",
    baseUrl: "http://127.0.0.1:8101",
    speaker: "Aiden",
    apiKey: "",
    model: "",
    instruct: null,
  })
})

it("语音 env 生效（STT_API_KEY/STT_MODEL/TTS_API_KEY/TTS_MODEL/TTS_INSTRUCT）", async () => {
  process.env.STT_API_KEY = "sk-stt-env"
  process.env.STT_MODEL = "whisper-env"
  process.env.TTS_API_KEY = "sk-tts-env"
  process.env.TTS_MODEL = "tts-env"
  process.env.TTS_INSTRUCT = "用平静的语气"
  const { resolveConfig } = await import("@/lib/config")
  const cfg = await resolveConfig()
  expect(cfg.stt.apiKey).toBe("sk-stt-env")
  expect(cfg.stt.model).toBe("whisper-env")
  expect(cfg.tts.apiKey).toBe("sk-tts-env")
  expect(cfg.tts.model).toBe("tts-env")
  expect(cfg.tts.instruct).toBe("用平静的语气")
})

it("saveConfig 合并 stt/tts 新字段并落盘", async () => {
  const { saveConfig, resolveConfig } = await import("@/lib/config")
  await saveConfig({
    stt: { provider: "openai-compatible", baseUrl: "https://api.x.com/v1", apiKey: "sk-s", model: "whisper-1" },
    tts: { provider: "openai-compatible", model: "tts-1", instruct: "calm" },
  })
  const raw = JSON.parse(readFileSync(path.join(process.env.DATA_DIR!, "config.json"), "utf-8"))
  expect(raw.stt).toEqual({ provider: "openai-compatible", baseUrl: "https://api.x.com/v1", apiKey: "sk-s", model: "whisper-1" })
  expect(raw.tts.provider).toBe("openai-compatible")
  expect(raw.tts.model).toBe("tts-1")
  expect(raw.tts.instruct).toBe("calm")
  const cfg = await resolveConfig()
  expect(cfg.stt.apiKey).toBe("sk-s")
  expect(cfg.stt.model).toBe("whisper-1")
  expect(cfg.tts.model).toBe("tts-1")
  expect(cfg.tts.instruct).toBe("calm")
})

it("env 层生效", async () => {
  process.env.CHAT_BASE_URL = "https://api.example.com"
  process.env.TTS_SPEAKER = "Serena"
  const { resolveConfig } = await import("@/lib/config")
  const cfg = await resolveConfig()
  expect(cfg.chat.baseUrl).toBe("https://api.example.com")
  expect(cfg.tts.speaker).toBe("Serena")
})

it("ocr env 覆盖默认值", async () => {
  process.env.OCR_PROVIDER = "rapidocr-local"
  process.env.OCR_BASE_URL = "http://192.168.1.8:8102"
  const { resolveConfig } = await import("@/lib/config")
  expect((await resolveConfig()).ocr).toEqual({ provider: "rapidocr-local", baseUrl: "http://192.168.1.8:8102" })
})

it("saveConfig 合并 ocr 且存储层覆盖 env 层", async () => {
  process.env.OCR_BASE_URL = "http://from-env:8102"
  const { saveConfig, resolveConfig } = await import("@/lib/config")
  await saveConfig({ ocr: { baseUrl: "http://127.0.0.1:9000" } })
  const raw = JSON.parse(readFileSync(path.join(process.env.DATA_DIR!, "config.json"), "utf-8"))
  expect(raw.ocr).toEqual({ provider: "rapidocr-local", baseUrl: "http://127.0.0.1:9000" })
  expect((await resolveConfig()).ocr.baseUrl).toBe("http://127.0.0.1:9000")
})

it("存储层覆盖 env 层（设置页优先）", async () => {
  process.env.CHAT_MODEL = "env-model"
  writeFileSync(path.join(process.env.DATA_DIR!, "config.json"), JSON.stringify({ chat: { model: "stored-model" } }))
  const { resolveConfig } = await import("@/lib/config")
  expect((await resolveConfig()).chat.model).toBe("stored-model")
})

it("saveConfig 合并落盘且原子", async () => {
  const { saveConfig, resolveConfig } = await import("@/lib/config")
  await saveConfig({ chat: { model: "m2" }, tts: { speaker: "Ryan" } })
  const raw = JSON.parse(readFileSync(path.join(process.env.DATA_DIR!, "config.json"), "utf-8"))
  expect(raw.chat.model).toBe("m2")
  expect(raw.tts.speaker).toBe("Ryan")
  expect((await resolveConfig()).chat.model).toBe("m2")
})

it("saveConfig 未触及的 env 值仍在解析结果中", async () => {
  process.env.CHAT_BASE_URL = "https://from-env"
  const { saveConfig, resolveConfig } = await import("@/lib/config")
  await saveConfig({ chat: { model: "only-model" } })
  const cfg = await resolveConfig()
  expect(cfg.chat.baseUrl).toBe("https://from-env")
  expect(cfg.chat.model).toBe("only-model")
})

it("maskKey 脱敏", async () => {
  const { maskKey } = await import("@/lib/config")
  expect(maskKey("sk-abcdef1234")).toEqual({ configured: true, tail: "1234" })
  expect(maskKey("")).toEqual({ configured: false, tail: "" })
})
