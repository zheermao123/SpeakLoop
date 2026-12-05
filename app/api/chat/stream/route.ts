import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { trimContext } from "@/lib/context-window"
import { buildSystemPrompt } from "@/lib/prompts"
import { getChat } from "@/lib/providers/types"
import { SentenceStream, stripGoalMarkers, trailingMarkerPrefix } from "@/lib/sentence-stream"
import { getScenario } from "@/lib/services/scenario"
import { listWords, selectForInjection } from "@/lib/services/vocab"

const MessageSchema = z.object({ role: z.enum(["user", "assistant"]), content: z.string() })
const BodySchema = z.object({
  sessionId: z.string().optional(),
  scenarioId: z.string(),
  messages: z.array(MessageSchema),
})

export async function POST(req: NextRequest) {
  const parsed = BodySchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "请求参数不合法" }, { status: 400 })
  const { scenarioId, messages } = parsed.data
  const scenario = await getScenario(scenarioId)
  if (!scenario) return new Response("scenario not found", { status: 404 })
  const vocab = selectForInjection(await listWords())
  const system = buildSystemPrompt(scenario, vocab)
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (obj: unknown) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`))
      const ss = new SentenceStream(s => {
        if (s) send({ type: "sentence", text: s })
      })
      let displayBuf = ""
      let displaySent = 0
      const displayGoals: number[] = []
      try {
        const chat = await getChat()
        const full = await chat.chatStream(system, trimContext(messages), d => {
          ss.push(d)
          displayBuf = stripGoalMarkers(displayBuf + d, displayGoals)
          const hold = trailingMarkerPrefix(displayBuf)
          const safe = hold ? displayBuf.slice(0, displayBuf.length - hold) : displayBuf
          if (safe.length > displaySent) {
            send({ type: "delta", text: safe.slice(displaySent) })
            displaySent = safe.length
          }
        })
        ss.flush()
        const stripped = full.replace(/\[GOAL_DONE:\d+\]/g, "")
        const tail = trailingMarkerPrefix(stripped)
        const reply = (tail ? stripped.slice(0, stripped.length - tail) : stripped)
          .replace(/ {2,}/g, " ")
          .trim()
        send({ type: "done", goalsDone: ss.goals, reply })
      } catch {
        send({ type: "error", message: "对话服务暂时不可用" })
      } finally {
        controller.close()
      }
    },
  })
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" },
  })
}
