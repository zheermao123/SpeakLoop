import { randomUUID } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { resolveConfig } from "@/lib/config"
import { getSTT } from "@/lib/providers/types"
import { saveAudio } from "@/lib/services/practice"

const MAX_AUDIO_BYTES = 25 * 1024 * 1024

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData()
    const sessionId = String(form.get("sessionId") ?? "")
    const file = form.get("audio") as File | null
    if (!sessionId || !file) return NextResponse.json({ error: "sessionId and audio required" }, { status: 400 })
    const buf = Buffer.from(await file.arrayBuffer())
    if (buf.byteLength > MAX_AUDIO_BYTES) return NextResponse.json({ error: "音频超过 25MB 上限" }, { status: 413 })
    const turnId = randomUUID()
    const audioUrl = await saveAudio(sessionId, turnId, buf)
    const cfg = await resolveConfig()
    const stt = await getSTT()
    const result = await stt.transcribe(new Blob([buf]))
    return NextResponse.json({
      turnId,
      text: result.text,
      audioUrl,
      sttProvider: cfg.stt.provider,
    })
  } catch (e) {
    return NextResponse.json({ error: `语音识别失败：${(e as Error).message}` }, { status: 500 })
  }
}
