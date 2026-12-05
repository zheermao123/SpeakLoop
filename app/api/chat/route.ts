import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { trimContext } from "@/lib/context-window"
import { parseGoalMarker } from "@/lib/goal-marker"
import { buildSystemPrompt, modeInstruction } from "@/lib/prompts"
import { getChat } from "@/lib/providers/types"
import { getScenario } from "@/lib/services/scenario"
import { listWords, selectForInjection } from "@/lib/services/vocab"

const MessageSchema = z.object({ role: z.enum(["user", "assistant"]), content: z.string() })
const BodySchema = z.object({
  sessionId: z.string().optional(),
  scenarioId: z.string(),
  messages: z.array(MessageSchema),
  mode: z.enum(["simplify", "hint"]).optional(),
})

export async function POST(req: NextRequest) {
  const parsed = BodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "请求参数不合法" }, { status: 400 })
  const { scenarioId, messages, mode } = parsed.data
  const scenario = await getScenario(scenarioId)
  if (!scenario) return NextResponse.json({ error: "scenario not found" }, { status: 404 })
  try {
    const vocab = selectForInjection(await listWords())
    const system = buildSystemPrompt(scenario, vocab) + modeInstruction(mode)
    const chat = await getChat()
    const raw = await chat.chat(system, trimContext(messages))
    const { clean, goals } = parseGoalMarker(raw)
    return NextResponse.json({ reply: clean, goalsDone: goals })
  } catch {
    return NextResponse.json({ error: "对话服务暂时不可用" }, { status: 502 })
  }
}
