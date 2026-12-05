import { promises as fs } from "node:fs"
import path from "node:path"

export interface AppConfig {
  chat: { provider: string; baseUrl: string; apiKey: string; model: string; headers?: Record<string, string> }
  stt: { provider: string; baseUrl: string; apiKey: string; model: string }
  tts: { provider: string; baseUrl: string; speaker: string; apiKey: string; model: string; instruct: string | null }
  ocr: { provider: string; baseUrl: string }
}

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] }

const DEFAULTS: AppConfig = {
  chat: { provider: "openai-compatible", baseUrl: "", apiKey: "", model: "" },
  stt: { provider: "qwen3-local", baseUrl: "http://127.0.0.1:8100", apiKey: "", model: "" },
  tts: { provider: "qwen3-local", baseUrl: "http://127.0.0.1:8101", speaker: "Aiden", apiKey: "", model: "", instruct: null },
  ocr: { provider: "rapidocr-local", baseUrl: "http://127.0.0.1:8102" },
}

export function resolveDataDir() {
  return process.env.DATA_DIR ?? path.join(process.cwd(), "data")
}

function file() {
  return path.join(resolveDataDir(), "config.json")
}

function safeParseHeaders(raw: string): Record<string, string> | undefined {
  try {
    const v = JSON.parse(raw)
    return typeof v === "object" && v && !Array.isArray(v) ? (v as Record<string, string>) : undefined
  } catch {
    return undefined
  }
}

async function readStored(): Promise<DeepPartial<AppConfig>> {
  try {
    return JSON.parse(await fs.readFile(file(), "utf-8"))
  } catch {
    return {}
  }
}

function merge(base: AppConfig, patch: DeepPartial<AppConfig>): AppConfig {
  const out = structuredClone(base)
  if (patch.chat) Object.assign(out.chat, patch.chat)
  if (patch.stt) Object.assign(out.stt, patch.stt)
  if (patch.tts) Object.assign(out.tts, patch.tts)
  if (patch.ocr) Object.assign(out.ocr, patch.ocr)
  return out
}

export async function resolveConfig(): Promise<AppConfig> {
  const fromEnv: AppConfig = {
    chat: {
      provider: process.env.CHAT_PROVIDER ?? DEFAULTS.chat.provider,
      baseUrl: process.env.CHAT_BASE_URL ?? "",
      apiKey: process.env.CHAT_API_KEY ?? "",
      model: process.env.CHAT_MODEL ?? "",
      headers: process.env.CHAT_HEADERS ? safeParseHeaders(process.env.CHAT_HEADERS) : undefined,
    },
    stt: {
      provider: process.env.STT_PROVIDER ?? DEFAULTS.stt.provider,
      baseUrl: process.env.STT_BASE_URL ?? DEFAULTS.stt.baseUrl,
      apiKey: process.env.STT_API_KEY ?? "",
      model: process.env.STT_MODEL ?? "",
    },
    tts: {
      provider: process.env.TTS_PROVIDER ?? DEFAULTS.tts.provider,
      baseUrl: process.env.TTS_BASE_URL ?? DEFAULTS.tts.baseUrl,
      speaker: process.env.TTS_SPEAKER ?? DEFAULTS.tts.speaker,
      apiKey: process.env.TTS_API_KEY ?? "",
      model: process.env.TTS_MODEL ?? "",
      instruct: process.env.TTS_INSTRUCT ?? null,
    },
    ocr: {
      provider: process.env.OCR_PROVIDER ?? DEFAULTS.ocr.provider,
      baseUrl: process.env.OCR_BASE_URL ?? DEFAULTS.ocr.baseUrl,
    },
  }
  return merge(fromEnv, await readStored())
}

let queue: Promise<unknown> = Promise.resolve()

export async function saveConfig(patch: DeepPartial<AppConfig>): Promise<AppConfig> {
  const job = queue.then(async () => {
    const merged = merge(await resolveConfig(), patch)
    const target = file()
    const tmp = `${target}.${process.pid}.tmp`
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.writeFile(tmp, JSON.stringify(merged, null, 2), "utf-8")
    await fs.rename(tmp, target)
    return merged
  })
  queue = job.catch(() => undefined)
  return job
}

export function maskKey(key: string): { configured: boolean; tail: string } {
  if (!key) return { configured: false, tail: "" }
  return { configured: true, tail: key.slice(-4) }
}
