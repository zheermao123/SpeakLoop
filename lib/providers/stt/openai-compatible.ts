import { STTProvider, STTResult } from "@/lib/providers/types"

interface SttCfg {
  baseUrl: string
  apiKey: string
  model: string
  fetchImpl?: typeof fetch
}

export class OpenAICompatibleStt implements STTProvider {
  private f: typeof fetch
  constructor(private cfg: SttCfg) {
    this.f = cfg.fetchImpl ?? fetch
  }

  async transcribe(audio: Blob, _options?: { language?: string }): Promise<STTResult> {
    const fd = new FormData()
    fd.set("file", audio, "turn.webm")
    fd.set("model", this.cfg.model)
    const r = await this.f(`${this.cfg.baseUrl.replace(/\/$/, "")}/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.cfg.apiKey}` },
      body: fd,
      signal: AbortSignal.timeout(60000),
    })
    if (!r.ok) throw new Error(`stt failed: ${r.status}`)
    const j = await r.json()
    return { text: String(j.text ?? "") }
  }
}
