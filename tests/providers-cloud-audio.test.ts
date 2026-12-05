import { expect, it } from "vitest"
import { OpenAICompatibleStt } from "@/lib/providers/stt/openai-compatible"
import { OpenAICompatibleTts } from "@/lib/providers/tts/openai-compatible"

it("cloud stt：multipart 请求形状正确并返回文本", async () => {
  let url = ""
  let init: RequestInit = {}
  const stt = new OpenAICompatibleStt({
    baseUrl: "https://api.example.com/v1/",
    apiKey: "sk-stt",
    model: "whisper-1",
    fetchImpl: async (u, i) => {
      url = String(u)
      init = i as RequestInit
      return { ok: true, json: async () => ({ text: "hello world" }) } as unknown as Response
    },
  })
  const r = await stt.transcribe(new Blob(["x"]))
  expect(r.text).toBe("hello world")
  expect(url).toBe("https://api.example.com/v1/audio/transcriptions")
  expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk-stt")
  const fd = init.body as FormData
  expect(fd.get("model")).toBe("whisper-1")
  expect(fd.get("file")).toBeTruthy()
})

it("cloud stt：非 2xx 抛错", async () => {
  const stt = new OpenAICompatibleStt({
    baseUrl: "https://api.example.com/v1",
    apiKey: "sk-stt",
    model: "whisper-1",
    fetchImpl: async () => ({ ok: false, status: 401 }) as unknown as Response,
  })
  await expect(stt.transcribe(new Blob(["x"]))).rejects.toThrow("401")
})

it("cloud tts：JSON 请求形状正确并返回音频字节", async () => {
  let url = ""
  let init: RequestInit = {}
  const wav = new ArrayBuffer(8)
  const tts = new OpenAICompatibleTts({
    baseUrl: "https://api.example.com/v1/",
    apiKey: "sk-tts",
    model: "tts-1",
    speaker: "Serena",
    fetchImpl: async (u, i) => {
      url = String(u)
      init = i as RequestInit
      return { ok: true, arrayBuffer: async () => wav } as unknown as Response
    },
  })
  const out = await tts.synthesize("Hi.", { instruct: "gentle" })
  expect(out).toBe(wav)
  expect(url).toBe("https://api.example.com/v1/audio/speech")
  const h = init.headers as Record<string, string>
  expect(h.Authorization).toBe("Bearer sk-tts")
  expect(h["Content-Type"]).toBe("application/json")
  expect(JSON.parse(String(init.body))).toEqual({
    model: "tts-1",
    input: "Hi.",
    voice: "Serena",
    response_format: "wav",
    instruct: "gentle",
  })
})

it("cloud tts：speaker 覆盖默认音色，无 instruct 时省略字段", async () => {
  let body = ""
  const tts = new OpenAICompatibleTts({
    baseUrl: "https://api.example.com/v1",
    apiKey: "sk-tts",
    model: "tts-1",
    speaker: "Serena",
    fetchImpl: async (_u, i) => {
      body = String(i?.body)
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(4) } as unknown as Response
    },
  })
  await tts.synthesize("Hi.", { speaker: "Dylan" })
  expect(JSON.parse(body)).toEqual({ model: "tts-1", input: "Hi.", voice: "Dylan", response_format: "wav" })
})

it("cloud tts：非 2xx 抛错", async () => {
  const tts = new OpenAICompatibleTts({
    baseUrl: "https://api.example.com/v1",
    apiKey: "sk-tts",
    model: "tts-1",
    fetchImpl: async () => ({ ok: false, status: 503 }) as unknown as Response,
  })
  await expect(tts.synthesize("Hi.")).rejects.toThrow("503")
})
