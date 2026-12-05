import { resolveConfig } from "@/lib/config"

export interface STTResult {
  text: string
  confidence?: number
  segments?: unknown[]
}

export interface STTProvider {
  transcribe(audio: Blob, options?: { language?: string }): Promise<STTResult>
}

export interface ChatProvider {
  chat(
    system: string,
    messages: { role: "user" | "assistant"; content: string }[]
  ): Promise<string>
  chatStream(
    system: string,
    messages: { role: "user" | "assistant"; content: string }[],
    onDelta: (delta: string) => void
  ): Promise<string>
}

export interface TTSProvider {
  synthesize(text: string, options?: { speaker?: string; instruct?: string | null }): Promise<ArrayBuffer>
}

export async function getSTT(): Promise<STTProvider> {
  const cfg = await resolveConfig()
  if (cfg.stt.provider === "qwen3-local") {
    const { Qwen3LocalStt } = await import("@/lib/providers/stt/qwen3-local")
    return new Qwen3LocalStt(cfg.stt.baseUrl)
  }
  if (cfg.stt.provider === "openai-compatible") {
    if (!cfg.stt.baseUrl || !cfg.stt.model) {
      throw new Error("openai-compatible STT 需要 BaseURL 与 Model（apiKey 可空）")
    }
    const { OpenAICompatibleStt } = await import("@/lib/providers/stt/openai-compatible")
    return new OpenAICompatibleStt({ baseUrl: cfg.stt.baseUrl, apiKey: cfg.stt.apiKey, model: cfg.stt.model })
  }
  throw new Error(`语音识别 provider 无效：${cfg.stt.provider}（可选：qwen3-local、openai-compatible）`)
}

export async function getChat(): Promise<ChatProvider> {
  const cfg = await resolveConfig()
  if (cfg.chat.provider !== "openai-compatible") {
    throw new Error("对话未配置：请在 .env 或设置页配置 CHAT_PROVIDER=openai-compatible")
  }
  if (!cfg.chat.baseUrl || !cfg.chat.model) {
    throw new Error("openai-compatible 需要 CHAT_BASE_URL 与 CHAT_MODEL（apiKey 可空）")
  }
  const { OpenAICompatibleChatProvider } = await import("@/lib/providers/chat/openai-compatible")
  return new OpenAICompatibleChatProvider({
    baseUrl: cfg.chat.baseUrl,
    apiKey: cfg.chat.apiKey,
    model: cfg.chat.model,
    headers: cfg.chat.headers,
  })
}

export async function getTTS(): Promise<TTSProvider> {
  const cfg = await resolveConfig()
  if (cfg.tts.provider === "qwen3-local") {
    const { Qwen3LocalTts } = await import("@/lib/providers/tts/qwen3-local")
    return new Qwen3LocalTts(cfg.tts.baseUrl)
  }
  if (cfg.tts.provider === "openai-compatible") {
    if (!cfg.tts.baseUrl || !cfg.tts.model) {
      throw new Error("openai-compatible TTS 需要 BaseURL 与 Model（apiKey 可空）")
    }
    const { OpenAICompatibleTts } = await import("@/lib/providers/tts/openai-compatible")
    return new OpenAICompatibleTts({
      baseUrl: cfg.tts.baseUrl,
      apiKey: cfg.tts.apiKey,
      model: cfg.tts.model,
      speaker: cfg.tts.speaker,
      instruct: cfg.tts.instruct,
    })
  }
  throw new Error(`语音合成 provider 无效：${cfg.tts.provider}（可选：qwen3-local、openai-compatible）`)
}
