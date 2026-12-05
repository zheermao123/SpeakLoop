import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { resolveConfig } from "@/lib/config"
import { ttsCache } from "@/lib/services/tts-cache"
import { getTTS } from "@/lib/providers/types"

const BodySchema = z.object({
  text: z.string().min(1),
  speaker: z.string().optional(),
  instruct: z.string().optional(),
})

export async function POST(req: NextRequest) {
  const parsed = BodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "text 不能为空" }, { status: 400 })
  const { text, speaker, instruct } = parsed.data
  try {
    const cfg = await resolveConfig()
    const tts = await getTTS()
    const voice = speaker ?? cfg.tts.speaker
    const { buf, hit } = await ttsCache.synthesizeCached({
      text,
      speaker: voice,
      instruct,
      variant: `${cfg.tts.provider}:${cfg.tts.model || "local"}`,
      synth: () => tts.synthesize(text, { speaker: voice, instruct: instruct ?? null }),
    })
    return new Response(buf, { headers: { "Content-Type": "audio/wav", "X-TTS-Cache": hit ? "hit" : "miss" } })
  } catch (e) {
    return NextResponse.json({ error: `语音合成失败：${(e as Error).message}` }, { status: 500 })
  }
}
