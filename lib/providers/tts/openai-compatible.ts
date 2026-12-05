import { TTSProvider } from "@/lib/providers/types"

interface TtsCfg {
  baseUrl: string
  apiKey: string
  model: string
  speaker?: string
  instruct?: string | null
  fetchImpl?: typeof fetch
}

export class OpenAICompatibleTts implements TTSProvider {
  private f: typeof fetch
  constructor(private cfg: TtsCfg) {
    this.f = cfg.fetchImpl ?? fetch
  }

  async synthesize(text: string, options?: { speaker?: string; instruct?: string | null }): Promise<ArrayBuffer> {
    const voice = options?.speaker ?? this.cfg.speaker ?? "Aiden"
    const body: Record<string, unknown> = { model: this.cfg.model, input: text, voice, response_format: "wav" }
    const instruct = options?.instruct ?? this.cfg.instruct
    if (instruct) body.instruct = instruct
    const r = await this.f(`${this.cfg.baseUrl.replace(/\/$/, "")}/audio/speech`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.cfg.apiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(90000),
    })
    if (!r.ok) throw new Error(`tts failed: ${r.status}`)
    return r.arrayBuffer()
  }
}
