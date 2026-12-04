"use client"

import { Play } from "@phosphor-icons/react"
import { useEffect, useMemo, useRef, useState } from "react"
import { createAudio, errorOf, patchReading, postTts, readingUrl } from "@/components/ReadingApi"
import DictPopover from "@/components/DictPopover"
import ReadingArticle, { buildUnits, ReadingUnit } from "@/components/ReadingArticle"
import ReadingImages from "@/components/ReadingImages"
import ReadingTopbar, { ReaderStatus } from "@/components/ReadingTopbar"
import { Reading } from "@/lib/domain/types"
import { PlayerEvent, ReadingPlayer } from "@/lib/reading-player"

type Dict = { word: string; sentence: string; anchor: DOMRect }
type Selection = { text: string; left: number; top: number }

const IDLE: ReaderStatus = { currentId: null, playing: false, synth: null }

export default function ReadingReader({ id, onBack, onChanged }: { id: string; onBack: () => void; onChanged: () => void }) {
  const [reading, setReading] = useState<Reading | null>(null)
  const [missing, setMissing] = useState(false)
  const [player] = useState(() => new ReadingPlayer({ fetchAudio: postTts, createAudio }))
  const [status, setStatus] = useState<ReaderStatus>(IDLE)
  const [pausedAt, setPausedAt] = useState<number | null>(null)
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")
  const [editing, setEditing] = useState(false)
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [showImages, setShowImages] = useState(false)
  const [dict, setDict] = useState<Dict | null>(null)
  const [selection, setSelection] = useState<Selection | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const articleRef = useRef<HTMLElement>(null)
  const pregen = useRef(false)

  const units = useMemo(() => buildUnits(reading?.blocks ?? []), [reading])
  const blockUnits = useMemo(() => {
    const map = new Map<string, ReadingUnit[]>()
    for (const u of units) {
      const list = map.get(u.blockId)
      if (list) list.push(u)
      else map.set(u.blockId, [u])
    }
    return map
  }, [units])
  const unitsRef = useRef(units)
  useEffect(() => {
    unitsRef.current = units
  }, [units])

  useEffect(() => {
    let alive = true
    fetch(readingUrl(id))
      .then(async r => {
        if (!r.ok) throw new Error(String(r.status))
        return r.json()
      })
      .then((r: Reading) => {
        if (alive) setReading(r)
      })
      .catch(() => {
        if (alive) setMissing(true)
      })
    return () => {
      alive = false
    }
  }, [id])

  useEffect(() => player.subscribe((e: PlayerEvent) => {
    if (e.type === "error") {
      const unit = unitsRef.current.find(u => u.id === e.id)
      setNotice(unit ? `「${unit.text}」合成失败，已跳过` : "合成失败，已跳过")
    }
    if (e.type === "start") setNotice("")
    setStatus(prev => ({
      currentId: player.currentId,
      playing: player.playing,
      synth: e.type === "synth" ? { id: e.id, seconds: e.seconds } : e.type === "start" || e.type === "end" ? null : prev.synth,
    }))
  }), [player])

  useEffect(() => () => {
    player.stop()
    pregen.current = false
  }, [player])

  useEffect(() => {
    if (!status.currentId) return
    const article = articleRef.current
    if (!article) return
    const target = Array.from(article.querySelectorAll<HTMLElement>("[data-unit-id]")).find(n => n.dataset.unitId === status.currentId)
    target?.scrollIntoView({ behavior: "smooth", block: "center" })
  }, [status.currentId])

  useEffect(() => {
    if (editing) {
      setSelection(null)
      return
    }
    const collapse = () => {
      const sel = window.getSelection()
      if (!sel || sel.isCollapsed) setSelection(null)
    }
    document.addEventListener("selectionchange", collapse)
    return () => document.removeEventListener("selectionchange", collapse)
  }, [editing])

  function updateSelection() {
    const sel = window.getSelection()
    const article = articleRef.current
    if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !article) {
      setSelection(null)
      return
    }
    const range = sel.getRangeAt(0)
    const node = range.commonAncestorContainer
    const el = node instanceof HTMLElement ? node : node.parentElement
    const text = sel.toString().replace(/\s+/g, " ").trim()
    const rect = range.getBoundingClientRect()
    if (!el || !article.contains(el) || !text || (rect.width === 0 && rect.height === 0)) {
      setSelection(null)
      return
    }
    setSelection({
      text,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - 120)),
      top: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 40)),
    })
  }

  function handleWordClick(sentence: string) {
    return (word: string, el: HTMLSpanElement) => setDict({ word, sentence, anchor: el.getBoundingClientRect() })
  }

  function playFrom(startAt: number) {
    setPausedAt(null)
    player.play(units, startAt)
  }

  function toggle() {
    if (status.playing) {
      const i = units.findIndex(u => u.id === status.currentId)
      setPausedAt(i >= 0 ? i : null)
      player.stop()
      return
    }
    playFrom(pausedAt !== null ? Math.min(pausedAt, Math.max(0, units.length - 1)) : 0)
  }

  function step(delta: number) {
    const cur = status.currentId ? units.findIndex(u => u.id === status.currentId) : pausedAt
    if (cur === null || cur < 0 || units.length === 0) return
    const target = cur + delta
    if (target >= units.length) {
      setPausedAt(null)
      player.stop()
      return
    }
    playFrom(Math.max(0, target))
  }

  function playSelection() {
    if (!selection) return
    const text = selection.text
    setSelection(null)
    setPausedAt(null)
    window.getSelection()?.removeAllRanges()
    player.playText(text)
  }

  async function pregenerate() {
    if (pregen.current) {
      pregen.current = false
      return
    }
    pregen.current = true
    setProgress({ done: 0, total: units.length })
    for (let i = 0; i < units.length && pregen.current; i++) {
      await postTts(units[i].text)
      if (!pregen.current) break
      setProgress({ done: i + 1, total: units.length })
    }
    pregen.current = false
    setProgress(null)
  }

  async function saveTitle(title: string) {
    if (!reading || title === reading.title) return
    setError("")
    try {
      const r = await patchReading(id, { title })
      if (!r.ok) throw new Error(await errorOf(r, "标题保存失败"))
      const saved: Reading = await r.json()
      setReading(saved)
      onChanged()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  function startEdit() {
    if (!reading) return
    player.stop()
    setPausedAt(null)
    setDict(null)
    setDrafts(Object.fromEntries(reading.blocks.map(b => [b.id, b.kind === "heading" ? b.text : b.sentences.map(s => s.text).join(" ")])))
    setEditing(true)
  }

  async function saveBlocks() {
    if (!reading) return
    const blocks = reading.blocks.map(b => ({ id: b.id, kind: b.kind, text: (drafts[b.id] ?? "").trim() }))
    if (blocks.some(b => !b.text)) {
      setError("文本不能为空：请填写每个段落，或保留原文")
      return
    }
    setSaving(true)
    setError("")
    try {
      const r = await patchReading(id, { blocks })
      if (!r.ok) throw new Error(await errorOf(r, "保存失败"))
      const saved: Reading = await r.json()
      setReading(saved)
      setEditing(false)
      setPausedAt(null)
      onChanged()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    if (!reading || !window.confirm(`删除文章「${reading.title}」？\n识别结果与原图将一并删除，此操作无法撤销。`)) return
    setError("")
    try {
      const r = await fetch(readingUrl(id), { method: "DELETE" })
      if (!r.ok) throw new Error(await errorOf(r, "删除失败"))
      player.stop()
      onBack()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  if (missing) {
    return (
      <div className="card">
        <p style={{ margin: 0 }}>文章不存在或已被删除。</p>
        <button type="button" className="btn btn-secondary" style={{ marginTop: 12, display: "inline-flex" }} onClick={onBack}>
          返回列表
        </button>
      </div>
    )
  }
  if (!reading) return <p className="muted">加载中…</p>

  const imagesOn = showImages && reading.images.length > 0
  return (
    <div className="rd-reader">
      <ReadingTopbar
        reading={reading}
        sentenceCount={units.length - reading.blocks.filter(b => b.kind === "heading").length}
        unitCount={units.length}
        status={status}
        pausedAt={pausedAt}
        progress={progress}
        editing={editing}
        saving={saving}
        imagesOn={imagesOn}
        error={error}
        notice={notice}
        onBack={onBack}
        onSaveTitle={saveTitle}
        onToggle={toggle}
        onStep={step}
        onPregenerate={pregenerate}
        onToggleImages={() => setShowImages(v => !v)}
        onStartEdit={startEdit}
        onSave={saveBlocks}
        onCancelEdit={() => setEditing(false)}
        onRemove={remove}
      />
      <div className={"rd-layout" + (imagesOn ? " with-images" : "")}>
        <ReadingArticle
          containerRef={articleRef}
          blocks={reading.blocks}
          blockUnits={blockUnits}
          currentId={status.currentId}
          editing={editing}
          drafts={drafts}
          activeWord={dict?.word}
          onDraft={(blockId, text) => setDrafts(d => ({ ...d, [blockId]: text }))}
          onWordClick={handleWordClick}
          onPlayUnits={list => player.play(list)}
          onMouseUp={updateSelection}
          onKeyUp={updateSelection}
        />
        {imagesOn && <ReadingImages readingId={reading.id} images={reading.images} />}
      </div>
      {selection && !editing && (
        <button
          type="button"
          className="rd-sel-btn"
          style={{ left: selection.left, top: selection.top }}
          onMouseDown={e => e.preventDefault()}
          onClick={playSelection}
        >
          <Play size={12} weight="fill" aria-hidden="true" />
          播放选中
        </button>
      )}
      {dict && (
        <DictPopover
          key={`${dict.word}|${dict.sentence}`}
          word={dict.word}
          sentence={dict.sentence}
          anchor={dict.anchor}
          onClose={() => setDict(null)}
        />
      )}
    </div>
  )
}
