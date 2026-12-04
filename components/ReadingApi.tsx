import { Playable } from "@/lib/reading-player"

const jsonHeaders = { "Content-Type": "application/json" }

export async function errorOf(r: Response, fallback: string) {
  const j = (await r.json().catch(() => ({}))) as { error?: string }
  return j.error ?? `${fallback} (${r.status})`
}

export function readingUrl(id: string) {
  return `/api/readings/${encodeURIComponent(id)}`
}

export async function patchReading(id: string, body: { title?: string; blocks?: { id: string; kind: "heading" | "paragraph"; text: string }[] }) {
  return fetch(readingUrl(id), { method: "PATCH", headers: jsonHeaders, body: JSON.stringify(body) })
}

export async function postTts(text: string): Promise<ArrayBuffer | null> {
  try {
    const r = await fetch("/api/tts", { method: "POST", headers: jsonHeaders, body: JSON.stringify({ text }) })
    if (!r.ok) return null
    return await r.arrayBuffer()
  } catch {
    return null
  }
}

export function createAudio(buf: ArrayBuffer): Playable {
  const src = URL.createObjectURL(new Blob([buf], { type: "audio/wav" }))
  const el = new Audio(src)
  let settled = false
  let resolvePlay: () => void = () => {}
  const finished = new Promise<void>(resolve => {
    resolvePlay = resolve
  })
  const settle = () => {
    if (settled) return
    settled = true
    el.onended = null
    el.onerror = null
    URL.revokeObjectURL(src)
    resolvePlay()
  }
  el.onended = settle
  el.onerror = settle
  return {
    play() {
      el.play().catch(settle)
      return finished
    },
    stop() {
      el.pause()
      settle()
    },
  }
}
