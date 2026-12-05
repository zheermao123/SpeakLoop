import { TTSProvider } from "@/lib/providers/types"

export class Qwen3LocalTts implements TTSProvider {
  private f: typeof fetch
  constructor(private baseUrl: string, fetchImpl?: typeof fetch) {
    this.f = fetchImpl ?? fetch
  }

  async synthesize(text: string, options?: { speaker?: string; instruct?: string | null }): Promise<ArrayBuffer> {
    const payload: Record<string, unknown> = { text, speaker: options?.speaker ?? "Aiden" }
    if (options?.instruct) payload.instruct = options.instruct
    const r = await this.f(`${this.baseUrl.replace(/\/$/, "")}/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(90000),
    })
    if (!r.ok) throw new Error(`tts failed: ${r.status}`)
    return r.arrayBuffer()
  }
}
