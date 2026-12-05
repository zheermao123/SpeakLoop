"use client"

import { Target, Translate } from "@phosphor-icons/react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useRef, useState } from "react"
import DictPopover from "@/components/DictPopover"
import Recorder from "@/components/Recorder"
import SpeakButton from "@/components/SpeakButton"
import { VoiceBanner, useVoiceProbes } from "@/components/VoiceStatus"
import WordText from "@/components/WordText"
import { AudioQueue, EnqueueHooks } from "@/lib/audio-queue"
import { Scenario, Session, Turn } from "@/lib/domain/types"
import { hasCjk } from "@/lib/word-token"

type Bubble = { role: "user" | "ai" | "coach"; text: string }
type Step = { name: "stt" | "chat" | "save"; retry: () => void }

const stepLabel: Record<Step["name"], string> = { stt: "语音识别", chat: "对话", save: "轮次保存" }

function trailingText(reply: string, sentences: string[]): string {
  let i = 0
  for (const s of sentences) {
    while (i < reply.length && /\s/.test(reply[i])) i++
    if (!reply.startsWith(s, i)) return ""
    i += s.length
  }
  return reply.slice(i).trim()
}

export default function PracticePage({ params }: { params: Promise<{ id: string }> }) {
  const router = useRouter()
  const [session, setSession] = useState<Session | null>(null)
  const [scenario, setScenario] = useState<Scenario | null>(null)
  const [missing, setMissing] = useState(false)
  const [bubbles, setBubbles] = useState<Bubble[]>([])
  const [goalProgress, setGoalProgress] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const [ttsDown, setTtsDown] = useState(false)
  const [failed, setFailed] = useState<Step | null>(null)
  const [keyboard, setKeyboard] = useState("")
  const [dict, setDict] = useState<{ word: string; sentence: string; anchor: DOMRect } | null>(null)
  const [zhMap, setZhMap] = useState<Record<string, string>>({})
  const [zhShown, setZhShown] = useState<string | null>(null)
  const [speakStatus, setSpeakStatus] = useState<{ key: string; phase: "synth" | "play"; since: number } | null>(null)

  const alive = useRef(true)
  const abortRef = useRef<AbortController | null>(null)
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pending = useRef<{ turnId?: string; audioUrl?: string; userText: string; sttProvider?: string; duration?: number } | null>(null)
  const audioQueue = useRef<AudioQueue | null>(null)
  const currentAudio = useRef<HTMLAudioElement | null>(null)
  const [phase, setPhase] = useState<{ label: string; since: number } | null>(null)
  const [, setTick] = useState(0)
  const { sttLoading } = useVoiceProbes()
  useEffect(() => {
    if (!phase && !(speakStatus && speakStatus.phase === "synth")) return
    const id = setInterval(() => setTick(t => t + 1), 500)
    return () => clearInterval(id)
  }, [phase, speakStatus])

  useEffect(() => () => {
    alive.current = false
    if (hoverTimer.current) clearTimeout(hoverTimer.current)
    abortRef.current?.abort()
    stopSpeaking()
  }, [])

  function setTtsDownSafe(v: boolean) {
    if (alive.current) setTtsDown(v)
  }

  function newAbort(): AbortController {
    const ac = new AbortController()
    abortRef.current = ac
    return ac
  }

  function queue(): AudioQueue {
    if (!audioQueue.current) {
      audioQueue.current = new AudioQueue(async buf => {
        await new Promise<void>(resolve => {
          const url = URL.createObjectURL(new Blob([buf], { type: "audio/wav" }))
          const a = new Audio(url)
          currentAudio.current = a
          let settled = false
          let guard: ReturnType<typeof setTimeout> | null = null
          const finish = () => {
            if (settled) return
            settled = true
            if (guard) clearTimeout(guard)
            if (currentAudio.current === a) currentAudio.current = null
            URL.revokeObjectURL(url)
            resolve()
          }
          guard = setTimeout(() => {
            setTtsDownSafe(true)
            finish()
          }, 60000)
          a.onended = () => {
            setTtsDownSafe(false)
            finish()
          }
          a.onerror = () => finish()
          a.play().catch(() => {
            setTtsDownSafe(true)
            finish()
          })
        })
      })
    }
    return audioQueue.current
  }

  function stopSpeaking() {
    const a = currentAudio.current
    if (a) {
      a.pause()
      if (a.src) URL.revokeObjectURL(a.src)
      if (currentAudio.current === a) currentAudio.current = null
    }
    queue().stop()
  }

  function aiHooks(): EnqueueHooks {
    return {
      onSynthStart: () => {
        if (!alive.current) return
        setSpeakStatus(prev => (prev && prev.key === "ai" ? prev : { key: "ai", phase: "synth", since: Date.now() }))
      },
      onPlayStart: () => {
        if (!alive.current) return
        setSpeakStatus({ key: "ai", phase: "play", since: Date.now() })
      },
      onSettle: () => {
        if (!alive.current) return
        setSpeakStatus(prev => (prev && prev.key === "ai" ? null : prev))
      },
    }
  }

  function speakNow(key: string, text: string) {
    setSpeakStatus({ key, phase: "synth", since: Date.now() })
    queue().enqueue(() => postTts(text), {
      onSynthDone: () =>
        setSpeakStatus(prev => (prev && prev.key === key && prev.phase === "synth" ? { key, phase: "play", since: Date.now() } : prev)),
      onSettle: () => setSpeakStatus(prev => (prev && prev.key === key ? null : prev)),
    })
  }

  function speakSentence(text: string) {
    if (!alive.current) return
    queue().enqueue(() => postTts(text), aiHooks())
  }

  function speakStatusOf(key: string): { phase: "synth" | "play"; seconds: number } | null {
    if (!speakStatus || speakStatus.key !== key) return null
    return { phase: speakStatus.phase, seconds: Math.floor((Date.now() - speakStatus.since) / 1000) }
  }

  async function postTts(text: string): Promise<ArrayBuffer | null> {
    try {
      const r = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, speaker: scenario?.voice }),
      })
      if (!r.ok) throw new Error()
      return await r.arrayBuffer()
    } catch {
      setTtsDownSafe(true)
      return null
    }
  }

  function handleWordClick(sentence: string) {
    return (word: string, el: HTMLSpanElement) => {
      setDict({ word, sentence, anchor: el.getBoundingClientRect() })
    }
  }

  async function ensureZh(text: string) {
    if (zhMap[text]) return
    setZhMap(prev => ({ ...prev, [text]: "翻译中…" }))
    try {
      const r = await fetch("/api/translate", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      })
      if (!r.ok) throw new Error(`翻译失败 (${r.status})`)
      const j = await r.json()
      if (!alive.current) return
      setZhMap(prev => ({ ...prev, [text]: j.translation }))
    } catch (e) {
      if (!alive.current) return
      setZhMap(prev => ({ ...prev, [text]: (e as Error).message }))
    }
  }

  useEffect(() => {
    (async () => {
      const { id } = await params
      const s: Session = await fetch(`/api/sessions/${id}`).then(r => r.json())
      if (!alive.current) return
      setSession(s)
      setGoalProgress(s.goalProgress ?? [])
      const all: Scenario[] = await fetch("/api/scenarios").then(r => r.json())
      if (!alive.current) return
      const found = all.find(x => x.id === s.scenarioId) ?? null
      setScenario(found)
      if (!found) setMissing(true)
      setBubbles(s.turns.map(t => [{ role: "user" as const, text: t.userText }, { role: "ai" as const, text: t.aiText }]).flat())
    })()
  }, [params])

  async function runStt(blob: Blob, durationMs?: number) {
    setBusy(true); setFailed(null)
    setPhase({ label: "语音识别", since: Date.now() })
    const ac = newAbort()
    const form = new FormData()
    form.set("sessionId", session!.id)
    form.set("audio", blob, "turn.webm")
    let r: Response
    try {
      r = await fetch("/api/stt", { method: "POST", body: form, signal: ac.signal })
    } catch {
      if (!alive.current) return
      setPhase(null); setBusy(false); setFailed({ name: "stt", retry: () => runStt(blob, durationMs) }); return
    }
    if (!r.ok) { setPhase(null); setBusy(false); setFailed({ name: "stt", retry: () => runStt(blob, durationMs) }); return }
    const data = await r.json()
    if (!alive.current) return
    setPhase(null)
    pending.current = { turnId: data.turnId, audioUrl: data.audioUrl, userText: data.text, sttProvider: data.sttProvider, duration: durationMs }
    await runChatStream(data.text)
  }

  async function runChatStream(userText: string) {
    setBusy(true); setFailed(null)
    const ac = newAbort()
    const messages = bubbles
      .filter(b => b.role !== "coach")
      .map(b => ({ role: b.role === "user" ? "user" as const : "assistant" as const, content: b.text }))
    messages.push({ role: "user", content: userText })
    setBubbles(b => [...b, { role: "user", text: userText }, { role: "ai", text: "" }])
    let res: Response
    try {
      res = await fetch("/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: session!.id, scenarioId: session!.scenarioId, messages }),
        signal: ac.signal,
      })
      if (!res.ok || !res.body) throw new Error(`stream ${res.status}`)
    } catch {
      if (!alive.current) return
      setBubbles(b => b.slice(0, -2))
      setBusy(false)
      setFailed({ name: "chat", retry: () => runChatStream(userText) })
      return
    }
    const reader = res.body.getReader()
    const dec = new TextDecoder()
    let buf = ""
    let reply = ""
    const sentences: string[] = []
    const goalsDone: number[] = []
    let errored = false
    for (;;) {
      const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }))
      if (done) break
      buf += dec.decode(value, { stream: true })
      const frames = buf.split("\n\n")
      buf = frames.pop() ?? ""
      for (const f of frames) {
        const line = f.trim()
        if (!line.startsWith("data:")) continue
        let ev: { type: string; text?: string; reply?: string; goalsDone?: number[] }
        try {
          ev = JSON.parse(line.slice(5))
        } catch {
          continue
        }
        if (ev.type === "delta" && ev.text) {
          const t = ev.text
          if (!alive.current) return
          setBubbles(b => b.map((x, i) => (i === b.length - 1 && x.role === "ai" ? { ...x, text: x.text + t } : x)))
        } else if (ev.type === "sentence" && ev.text) {
          const s = ev.text
          sentences.push(s)
          speakSentence(s)
        } else if (ev.type === "done") {
          reply = ev.reply ?? ""
          goalsDone.push(...(ev.goalsDone ?? []))
        } else if (ev.type === "error") {
          errored = true
        }
      }
    }
    if (!alive.current) return
    if (errored || !reply) {
      setBubbles(b => b.slice(0, -2))
      setBusy(false)
      setFailed({ name: "chat", retry: () => runChatStream(userText) })
      return
    }
    setBubbles(b => b.map((x, i) => (i === b.length - 1 && x.role === "ai" ? { ...x, text: reply } : x)))
    setGoalProgress(g => Array.from(new Set([...g, ...goalsDone])))
    const turn: Turn = {
      id: pending.current?.turnId ?? crypto.randomUUID(),
      userText, aiText: reply,
      audioUrl: pending.current?.audioUrl,
      duration: pending.current?.duration,
      sttProvider: pending.current?.sttProvider ?? "keyboard",
      createdAt: new Date().toISOString(),
    }
    const ok = await persistTurn(turn, goalsDone)
    if (!alive.current || !ok) return
    pending.current = null
    setBusy(false)
    const rest = trailingText(reply, sentences)
    if (rest) speakSentence(rest)
  }

  async function runChat(mode: "simplify" | "hint") {
    setBusy(true); setFailed(null)
    const ac = newAbort()
    const messages = bubbles
      .filter(b => b.role !== "coach")
      .map(b => ({ role: b.role === "user" ? "user" as const : "assistant" as const, content: b.text }))
    let r: Response
    try {
      r = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: session!.id, scenarioId: session!.scenarioId, messages, mode }),
        signal: ac.signal,
      })
    } catch {
      if (!alive.current) return
      setBusy(false); setFailed({ name: "chat", retry: () => runChat(mode) }); return
    }
    if (!r.ok) { setBusy(false); setFailed({ name: "chat", retry: () => runChat(mode) }); return }
    const { reply } = await r.json()
    if (!alive.current) return
    setBubbles(b => [...b, { role: "coach", text: reply }])
    setBusy(false)
  }

  async function persistTurn(turn: Turn, goalsDone: number[]): Promise<boolean> {
    const ac = newAbort()
    const ok = await fetch(`/api/sessions/${session!.id}/turns`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ turn, goalsDone }),
      signal: ac.signal,
    }).then(r => r.ok, () => false)
    if (!alive.current) return false
    if (!ok) {
      setBusy(false)
      setFailed({
        name: "save",
        retry: async () => {
          if (await persistTurn(turn, goalsDone)) {
            pending.current = null
            setBusy(false)
          }
        },
      })
      return false
    }
    return true
  }

  async function endPractice() {
    setBusy(true)
    try {
      const r = await fetch("/api/report", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: session!.id }),
      })
      if (!alive.current) return
      if (r.status === 422) {
        const { raw } = await r.json()
        sessionStorage.setItem(`report-raw-${session!.id}`, raw ?? "")
      } else if (!r.ok) {
        setBusy(false)
        setFailed({ name: "chat", retry: endPractice })
        return
      }
      router.push(`/report/${session!.id}`)
    } catch {
      if (!alive.current) return
      setBusy(false)
      setFailed({ name: "chat", retry: endPractice })
    } finally {
      setBusy(false)
    }
  }

  if (missing) {
    return (
      <div className="card">
        <p style={{ margin: 0 }}>这个场景已被删除，无法继续本次练习。</p>
        <Link href="/scenarios" className="btn btn-secondary" style={{ marginTop: 12, display: "inline-flex" }}>选择其他场景</Link>
      </div>
    )
  }
  if (!session || !scenario) return <p className="muted">加载中…</p>
  return (
    <div className="page-container">
      <VoiceBanner />
      <div className="practice-grid">
        <div className="practice-left-col">
          <div className="card">
            <div className="muted" style={{ fontSize: 12 }}>当前练习场景</div>
            <b>{scenario.title}</b>
            {scenario.personaZh && <div>{scenario.personaZh}</div>}
            <div style={{ background: "var(--bg-inset)", borderRadius: 12, padding: 12, marginTop: 12 }}>
              <div className="muted" style={{ fontSize: 11 }}>EN PERSONA</div>
              <WordText text={scenario.persona} onWordClick={handleWordClick(scenario.persona)} activeWord={dict?.word} />
              <SpeakButton onSpeak={() => speakNow("persona", scenario.persona)} label="朗读角色设定" status={speakStatusOf("persona")} />
            </div>
          </div>
          <div className="card">
            <div className="row" style={{ justifyContent: "space-between" }}>
              <b><Target size={16} /> 练习目标</b>
              <span className="muted">已完成 {goalProgress.length}/{scenario.goals.length}</span>
            </div>
            <div className="goal-list" role="list" aria-label="练习目标进度">
              {scenario.goals.map((g, i) => (
                <div
                  key={i}
                  role="listitem"
                  className={"goal-row" + (goalProgress.includes(i) ? " done" : "")}
                  onMouseEnter={() => { if (hoverTimer.current) clearTimeout(hoverTimer.current); hoverTimer.current = setTimeout(() => { setZhShown(`goal-${i}`); ensureZh(g) }, 300) }}
                  onMouseLeave={() => { if (hoverTimer.current) { clearTimeout(hoverTimer.current); hoverTimer.current = null }; setZhShown(null) }}
                  onClick={e => { if (!(e.target as HTMLElement).closest(".word-chip")) { setZhShown(prev => (prev === `goal-${i}` ? null : `goal-${i}`)); ensureZh(g) } }}
                >
                  <span className="goal-checkbox" aria-hidden="true">{goalProgress.includes(i) ? "✓" : ""}</span>
                  <div className="goal-main">
                    {i}. <WordText text={g} onWordClick={handleWordClick(g)} activeWord={dict?.word} />
                    {zhShown === `goal-${i}` && zhMap[g] && <div className="zh-line"><span className="zh-label">译文</span>{zhMap[g]}</div>}
                  </div>
                  <SpeakButton onSpeak={() => speakNow(`goal-${i}`, g)} label={`朗读目标 ${i}`} status={speakStatusOf(`goal-${i}`)} />
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="practice-right-col">
          {ttsDown && <span className="chip">语音服务离线（文字模式）</span>}
          {speakStatus?.key === "ai" && (
            <span className="chip">
              {speakStatus.phase === "synth" ? `语音合成中 ${Math.floor((Date.now() - speakStatus.since) / 1000)}s` : "语音播放中"}
            </span>
          )}
          <div className="bubble-stream">
            {bubbles.map((b, i) => {
              const canTranslate = !hasCjk(b.text)
              const speakingNow = busy && b.role === "ai" && i === bubbles.length - 1
              return (
                <div
                  key={i}
                  className={`bubble ${b.role === "user" ? "bubble-user" : b.role === "ai" ? "bubble-ai" : "bubble-coach"}`}
                  style={b.role === "ai" ? { border: "1px solid rgba(0, 0, 0, 0.06)" } : b.role === "coach" ? { background: "#FFF8E1", border: "1px solid #FFE082" } : undefined}
                  onMouseEnter={canTranslate && !busy ? () => { if (hoverTimer.current) clearTimeout(hoverTimer.current); hoverTimer.current = setTimeout(() => { setZhShown(`bubble-${i}`); ensureZh(b.text) }, 300) } : undefined}
                  onMouseLeave={canTranslate ? () => { if (hoverTimer.current) { clearTimeout(hoverTimer.current); hoverTimer.current = null }; setZhShown(null) } : undefined}
                >
                  <WordText text={b.text} onWordClick={handleWordClick(b.text)} activeWord={dict?.word} />
                  <div className="bubble-actions">
                    <SpeakButton onSpeak={() => speakNow(`bubble-${i}`, b.text)} label="朗读本句" disabled={speakingNow} status={speakStatusOf(`bubble-${i}`)} />
                    {canTranslate && (
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label="显示中文翻译"
                        aria-pressed={zhShown === `bubble-${i}`}
                        onClick={() => { setZhShown(prev => (prev === `bubble-${i}` ? null : `bubble-${i}`)); ensureZh(b.text) }}
                      >
                        <Translate size={16} weight="regular" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  {canTranslate && zhShown === `bubble-${i}` && zhMap[b.text] && (
                    <div className="zh-line"><span className="zh-label">译文</span>{zhMap[b.text]}</div>
                  )}
                </div>
              )
            })}
            {bubbles.length === 0 && (
              <p className="muted" style={{ textAlign: "center", marginTop: 48 }}>
                开始对话吧——点击说话录音，或用键盘输入英文
              </p>
            )}
          </div>
          {phase && (
            <p className="phase-timer-bar" aria-live="polite">
              {phase.label}中… {((Date.now() - phase.since) / 1000).toFixed(0)}s
              {phase.label === "语音识别" && sttLoading ? "（模型预热中）" : null}
            </p>
          )}
          {busy && !phase && <p className="muted">处理中…</p>}
          {failed && (
            <div className="card">
              <span className="muted">{stepLabel[failed.name]}失败</span>{" "}
              <button className="btn btn-secondary" onClick={failed.retry}>重试</button>
            </div>
          )}
          <div className="practice-dock">
            <div className="dock-assist-row">
              <button className="btn btn-secondary" disabled={busy || bubbles.length === 0}
                onClick={() => runChat("simplify")}>听不懂</button>
              <button className="btn btn-secondary" disabled={busy || bubbles.length === 0}
                onClick={() => runChat("hint")}>提示</button>
              <button className="btn btn-danger" disabled={busy || bubbles.length === 0} onClick={endPractice}>
                结束练习
              </button>
            </div>
            <div className="dock-input-row">
              <input className="ios-input" placeholder="或用键盘输入英文…" value={keyboard}
                onChange={e => setKeyboard(e.target.value)}
                onKeyDown={async e => {
                  if (e.key === "Enter" && keyboard.trim() && !busy) {
                    const t = keyboard.trim(); setKeyboard("")
                    pending.current = { userText: t }
                    await runChatStream(t)
                  }
                }} />
              <Recorder onRecorded={runStt} disabled={busy} />
            </div>
          </div>
        </div>
      </div>
      {dict && (
        <DictPopover
          key={`${dict.word}|${dict.sentence}`}
          word={dict.word}
          sentence={dict.sentence}
          anchor={dict.anchor}
          sessionId={session?.id}
          onClose={() => setDict(null)}
        />
      )}
    </div>
  )
}
