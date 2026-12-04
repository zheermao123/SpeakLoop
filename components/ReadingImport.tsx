"use client"

import { Image, Scan, X } from "@phosphor-icons/react"
import { useCallback, useEffect, useRef, useState } from "react"
import { errorOf } from "@/components/ReadingApi"
import { Reading } from "@/lib/domain/types"

const MAX_IMAGES = 10
const MAX_BYTES = 15 * 1024 * 1024
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"]

type Pending = { key: string; file: File; url: string }

const isImage = (f: File) => IMAGE_TYPES.includes(f.type)

export default function ReadingImport({ onImported }: { onImported: (reading: Reading) => void }) {
  const [pending, setPending] = useState<Pending[]>([])
  const [title, setTitle] = useState("")
  const [dragging, setDragging] = useState(false)
  const [busyAt, setBusyAt] = useState<number | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [error, setError] = useState("")
  const inputRef = useRef<HTMLInputElement>(null)
  const pendingRef = useRef<Pending[]>([])
  const nextKey = useRef(0)
  const dragDepth = useRef(0)

  const busy = busyAt !== null

  const commit = (next: Pending[]) => {
    pendingRef.current = next
    setPending(next)
  }

  const addFiles = useCallback((list: FileList | File[]) => {
    if (busy) return
    const current = pendingRef.current
    const added: Pending[] = []
    let problem = ""
    for (const file of Array.from(list)) {
      if (!isImage(file)) {
        problem = `「${file.name || "剪贴板内容"}」不是 JPG / PNG / WebP 图片，已忽略`
        continue
      }
      if (file.size > MAX_BYTES) {
        problem = `「${file.name}」超过 15MB，已忽略`
        continue
      }
      nextKey.current += 1
      added.push({ key: `img-${nextKey.current}`, file, url: URL.createObjectURL(file) })
    }
    const kept = added.slice(0, Math.max(0, MAX_IMAGES - current.length))
    for (const p of added.slice(kept.length)) URL.revokeObjectURL(p.url)
    if (added.length > kept.length) problem = `最多 ${MAX_IMAGES} 张图片，多出的 ${added.length - kept.length} 张已忽略`
    setError(problem)
    if (kept.length > 0) commit([...current, ...kept])
  }, [busy])

  const remove = (p: Pending) => {
    URL.revokeObjectURL(p.url)
    commit(pendingRef.current.filter(x => x.key !== p.key))
  }

  const clear = () => {
    for (const p of pendingRef.current) URL.revokeObjectURL(p.url)
    commit([])
  }

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []).filter(isImage)
      if (files.length === 0) return
      e.preventDefault()
      addFiles(files)
    }
    const prevent = (e: DragEvent) => e.preventDefault()
    window.addEventListener("paste", onPaste)
    window.addEventListener("dragover", prevent)
    window.addEventListener("drop", prevent)
    return () => {
      window.removeEventListener("paste", onPaste)
      window.removeEventListener("dragover", prevent)
      window.removeEventListener("drop", prevent)
    }
  }, [addFiles])

  useEffect(() => () => {
    for (const p of pendingRef.current) URL.revokeObjectURL(p.url)
    pendingRef.current = []
  }, [])

  useEffect(() => {
    if (busyAt === null) return
    setElapsed(0)
    const id = setInterval(() => setElapsed(Math.floor((Date.now() - busyAt) / 1000)), 500)
    return () => clearInterval(id)
  }, [busyAt])

  async function start() {
    const files = pendingRef.current.map(p => p.file)
    if (files.length === 0 || busy) return
    setBusyAt(Date.now())
    setError("")
    const form = new FormData()
    for (const f of files) form.append("images", f)
    const t = title.trim()
    if (t) form.set("title", t)
    try {
      const r = await fetch("/api/readings/import", { method: "POST", body: form })
      if (!r.ok) throw new Error(await errorOf(r, "识别失败"))
      const reading: Reading = await r.json()
      if (!reading?.id) throw new Error("识别失败：无效响应")
      clear()
      setTitle("")
      onImported(reading)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusyAt(null)
    }
  }

  const full = pending.length >= MAX_IMAGES

  return (
    <section className="card">
      <div className="dash-card-head">
        <h3>导入书页</h3>
        <span className="muted">JPG / PNG / WebP · 最多 {MAX_IMAGES} 张</span>
      </div>
      <div
        className={"rd-dropzone" + (dragging ? " rd-dragging" : "")}
        onDragEnter={e => {
          e.preventDefault()
          dragDepth.current += 1
          setDragging(true)
        }}
        onDragOver={e => e.preventDefault()}
        onDragLeave={() => {
          dragDepth.current -= 1
          if (dragDepth.current <= 0) {
            dragDepth.current = 0
            setDragging(false)
          }
        }}
        onDrop={e => {
          e.preventDefault()
          dragDepth.current = 0
          setDragging(false)
          addFiles(e.dataTransfer.files)
        }}
      >
        <Image size={28} aria-hidden="true" className="rd-dropzone-icon" />
        <div className="rd-dropzone-hint">把书页照片拖到这里，或在页面任意位置按 Ctrl+V 粘贴截图</div>
        <button type="button" className="btn btn-secondary rd-btn-sm" disabled={busy || full} onClick={() => inputRef.current?.click()}>
          <Image size={16} aria-hidden="true" />
          选择图片
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={e => {
            addFiles(e.target.files ?? [])
            e.target.value = ""
          }}
        />
      </div>
      {pending.length > 0 && (
        <>
          <ol className="rd-thumbs" aria-label="待识别图片">
            {pending.map((p, i) => (
              <li key={p.key} className="rd-thumb">
                <img src={p.url} alt={`第 ${i + 1} 张`} />
                <span className="rd-thumb-num">{i + 1}</span>
                <button type="button" className="rd-thumb-remove" aria-label={`移除第 ${i + 1} 张`} disabled={busy} onClick={() => remove(p)}>
                  <X size={10} weight="bold" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
          <label className="field" htmlFor="rd-import-title">标题（可选）</label>
          <input id="rd-import-title" className="input" placeholder="留空则自动识别" value={title} disabled={busy} onChange={e => setTitle(e.target.value)} />
        </>
      )}
      <div className="rd-actions">
        <button type="button" className="btn" disabled={busy || pending.length === 0} aria-busy={busy} onClick={start}>
          {busy ? (
            <>
              <span className="rd-spinner" aria-hidden="true" />
              识别中… {elapsed}s
            </>
          ) : (
            <>
              <Scan size={16} aria-hidden="true" />
              开始识别
            </>
          )}
        </button>
        <button type="button" className="btn btn-secondary" disabled={busy || pending.length === 0} onClick={clear}>
          清空
        </button>
      </div>
      {error && (
        <div className="alert-banner alert-red rd-import-error" role="alert">
          {error}
        </div>
      )}
    </section>
  )
}
