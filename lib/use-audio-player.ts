"use client"

import { useCallback, useEffect, useRef, useState } from "react"

export function useAudioPlayer(): { play: (key: string, text: string) => void; stop: () => void; currentKey: string | null; playing: boolean } {
  const [currentKey, setCurrentKey] = useState<string | null>(null)
  const seq = useRef(0)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const urlRef = useRef<string | null>(null)
  const alive = useRef(true)

  useEffect(() => () => {
    alive.current = false
    releaseAudio()
  }, [])

  function releaseAudio() {
    const a = audioRef.current
    if (a) {
      a.onended = null
      a.onerror = null
      a.pause()
      audioRef.current = null
    }
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current)
      urlRef.current = null
    }
  }

  const release = useCallback(() => releaseAudio(), [])

  const stop = useCallback(() => {
    seq.current += 1
    release()
    if (alive.current) setCurrentKey(null)
  }, [release])

  const play = useCallback((key: string, text: string) => {
    seq.current += 1
    const mySeq = seq.current
    release()
    if (alive.current) setCurrentKey(key)
    void (async () => {
      try {
        const r = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
        })
        if (!r.ok) throw new Error()
        const buf = await r.arrayBuffer()
        if (!alive.current || seq.current !== mySeq) return
        const url = URL.createObjectURL(new Blob([buf], { type: "audio/wav" }))
        const a = new Audio(url)
        audioRef.current = a
        urlRef.current = url
        const done = () => {
          if (seq.current !== mySeq) return
          release()
          if (alive.current) setCurrentKey(null)
        }
        a.onended = done
        a.onerror = done
        a.play().catch(done)
      } catch {
        if (alive.current && seq.current === mySeq) setCurrentKey(null)
      }
    })()
  }, [release])

  return { play, stop, currentKey, playing: currentKey !== null }
}
