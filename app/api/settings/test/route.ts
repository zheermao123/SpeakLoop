import { NextRequest, NextResponse } from "next/server"
import { resolveConfig } from "@/lib/config"
import { OpenAICompatibleChatProvider } from "@/lib/providers/chat/openai-compatible"
import { OpenAICompatibleStt } from "@/lib/providers/stt/openai-compatible"
import { OpenAICompatibleTts } from "@/lib/providers/tts/openai-compatible"

type TestBody = {
  target?: string
  chat?: { baseUrl?: string; model?: string; apiKey?: string }
  stt?: { provider?: string; baseUrl?: string; apiKey?: string; model?: string }
  tts?: { provider?: string; baseUrl?: string; apiKey?: string; model?: string }
  ocr?: { baseUrl?: string }
}

const validUrl = (u?: string) => (u && /^https?:\/\//.test(u.trim()) ? u.trim() : undefined)

function silenceWav(seconds = 1, sampleRate = 8000): ArrayBuffer {
  const n = sampleRate * seconds
  const buf = new ArrayBuffer(44 + n * 2)
  const v = new DataView(buf)
  const w = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i))
  }
  w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt ")
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true)
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true)
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true)
  return buf
}

async function healthProbe(base: string) {
  const r = await fetch(`${base.replace(/\/$/, "")}/health`, { signal: AbortSignal.timeout(5000) })
  const j = await r.json().catch(() => ({}) as Record<string, unknown>)
  return { ok: r.ok, detail: `health ${r.status} model_loaded=${String(j.model_loaded ?? "?")}` }
}

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as TestBody
  const target = body.target ?? "chat"
  const t0 = Date.now()
  try {
    const cfg = await resolveConfig()
    if (target === "chat") {
      const baseUrl = validUrl(body.chat?.baseUrl) ?? cfg.chat.baseUrl
      const model = body.chat?.model?.trim() || cfg.chat.model
      const apiKey = body.chat?.apiKey || cfg.chat.apiKey
      if (!baseUrl || !model) {
        return NextResponse.json({ ok: false, detail: "openai-compatible 需要 BaseURL 与 Model", ms: Date.now() - t0 })
      }
      const chat = new OpenAICompatibleChatProvider({ baseUrl, apiKey, model, headers: cfg.chat.headers })
      const reply = await chat.chat("You are a health probe. Reply with the single word: pong.", [
        { role: "user", content: "ping" },
      ])
      return NextResponse.json({ ok: true, detail: reply.slice(0, 80), ms: Date.now() - t0 })
    }
    if (target === "stt") {
      const provider = body.stt?.provider ?? cfg.stt.provider
      const baseUrl = validUrl(body.stt?.baseUrl) ?? cfg.stt.baseUrl
      if (provider === "openai-compatible") {
        const model = body.stt?.model?.trim() || cfg.stt.model
        const apiKey = body.stt?.apiKey || cfg.stt.apiKey
        if (!baseUrl || !model) {
          return NextResponse.json({ ok: false, detail: "openai-compatible 需要 BaseURL 与 Model", ms: Date.now() - t0 })
        }
        const stt = new OpenAICompatibleStt({ baseUrl, apiKey, model })
        const result = await stt.transcribe(new Blob([silenceWav()], { type: "audio/wav" }))
        return NextResponse.json({ ok: true, detail: `transcribe "${result.text.slice(0, 40)}"`, ms: Date.now() - t0 })
      }
      const health = await healthProbe(baseUrl)
      return NextResponse.json({ ...health, ms: Date.now() - t0 })
    }
    if (target === "tts") {
      const provider = body.tts?.provider ?? cfg.tts.provider
      const baseUrl = validUrl(body.tts?.baseUrl) ?? cfg.tts.baseUrl
      if (provider === "openai-compatible") {
        const model = body.tts?.model?.trim() || cfg.tts.model
        const apiKey = body.tts?.apiKey || cfg.tts.apiKey
        if (!baseUrl || !model) {
          return NextResponse.json({ ok: false, detail: "openai-compatible 需要 BaseURL 与 Model", ms: Date.now() - t0 })
        }
        const tts = new OpenAICompatibleTts({ baseUrl, apiKey, model, speaker: cfg.tts.speaker })
        const buf = await tts.synthesize("Hi.")
        return NextResponse.json({ ok: true, detail: `audio ${buf.byteLength} bytes`, ms: Date.now() - t0 })
      }
      const health = await healthProbe(baseUrl)
      return NextResponse.json({ ...health, ms: Date.now() - t0 })
    }
    if (target === "ocr") {
      const override = validUrl(body.ocr?.baseUrl)
      const base = override ?? cfg.ocr.baseUrl
      const health = await healthProbe(base)
      return NextResponse.json({ ...health, ms: Date.now() - t0 })
    }
    return NextResponse.json({ ok: false, detail: "unknown target", ms: Date.now() - t0 })
  } catch (e) {
    return NextResponse.json({ ok: false, detail: (e as Error).message, ms: Date.now() - t0 })
  }
}
