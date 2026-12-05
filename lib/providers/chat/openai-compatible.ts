import { ChatProvider } from "@/lib/providers/types"

interface ChatCfg {
  baseUrl: string
  apiKey: string
  model: string
  headers?: Record<string, string>
  fetchImpl?: typeof fetch
}

const CHAT_TIMEOUT_MS = 60000
const STREAM_IDLE_TIMEOUT_MS = 60000

export class OpenAICompatibleChatProvider implements ChatProvider {
  private f: typeof fetch
  constructor(private cfg: ChatCfg) {
    this.f = cfg.fetchImpl ?? fetch
  }

  private request(system: string, messages: { role: string; content: string }[], stream: boolean, signal?: AbortSignal): Promise<Response> {
    return this.f(`${this.cfg.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.cfg.apiKey}`,
        "User-Agent": "SpeakLoop/0.1.0",
        ...(this.cfg.headers ?? {}),
      },
      body: JSON.stringify({
        model: this.cfg.model,
        stream,
        messages: [{ role: "system", content: system }, ...messages],
      }),
      signal,
    })
  }

  async chat(
    system: string,
    messages: { role: "user" | "assistant"; content: string }[]
  ): Promise<string> {
    const r = await this.request(system, messages, false, AbortSignal.timeout(CHAT_TIMEOUT_MS))
    if (!r.ok) throw new Error(`chat ${r.status}: ${await r.text()}`)
    const j = await r.json()
    return j.choices?.[0]?.message?.content ?? ""
  }

  async chatStream(
    system: string,
    messages: { role: "user" | "assistant"; content: string }[],
    onDelta: (delta: string) => void
  ): Promise<string> {
    const abort = new AbortController()
    let idleTimer: ReturnType<typeof setTimeout> | null = null
    let failIdle: ((e: Error) => void) | undefined
    const idle = new Promise<never>((_, reject) => {
      failIdle = reject
    })
    const armIdle = () => {
      if (idleTimer) clearTimeout(idleTimer)
      idleTimer = setTimeout(() => {
        abort.abort()
        failIdle?.(new Error(`对话流超时：${STREAM_IDLE_TIMEOUT_MS / 1000} 秒未收到数据`))
      }, STREAM_IDLE_TIMEOUT_MS)
    }
    try {
      armIdle()
      const r = await Promise.race([this.request(system, messages, true, abort.signal), idle])
      if (!r.ok || !r.body) throw new Error(`chat stream ${r.status}: ${await r.text()}`)
      const reader = (r.body as ReadableStream<Uint8Array>).getReader()
      const dec = new TextDecoder()
      let buf = ""
      let full = ""
      for (;;) {
        const { done, value } = await Promise.race([reader.read(), idle])
        if (done) break
        armIdle()
        buf += dec.decode(value, { stream: true })
        const lines = buf.split("\n")
        buf = lines.pop() ?? ""
        for (const line of lines) {
          const t = line.trim()
          if (!t.startsWith("data:")) continue
          const payload = t.slice(5).trim()
          if (payload === "[DONE]") continue
          try {
            const j = JSON.parse(payload)
            const d = j.choices?.[0]?.delta?.content
            if (d) {
              full += d
              onDelta(d)
            }
          } catch {
            continue
          }
        }
      }
      return full
    } finally {
      if (idleTimer) clearTimeout(idleTimer)
    }
  }
}
