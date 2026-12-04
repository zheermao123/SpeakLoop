"use client"

import { Trash } from "@phosphor-icons/react"
import { useState } from "react"
import { errorOf } from "@/components/ReadingApi"
import ReadingImport from "@/components/ReadingImport"
import { Reading } from "@/lib/domain/types"
import { relativeTime } from "@/lib/format"

const h1Style = { margin: "0 0 20px", fontSize: 28, fontWeight: 700, letterSpacing: "-0.02em" }

function counts(r: Reading) {
  let paras = 0
  let sents = 0
  for (const b of r.blocks) {
    if (b.kind === "paragraph") {
      paras += 1
      sents += b.sentences.length
    }
  }
  return { paras, sents }
}

export default function ReadingList({
  readings,
  loading,
  onRefresh,
  onOpen,
}: {
  readings: Reading[]
  loading: boolean
  onRefresh: () => void
  onOpen: (id: string) => void
}) {
  const [removing, setRemoving] = useState<string | null>(null)
  const [error, setError] = useState("")

  async function remove(r: Reading) {
    if (!window.confirm(`删除文章「${r.title}」？\n识别结果与原图将一并删除，此操作无法撤销。`)) return
    setRemoving(r.id)
    setError("")
    try {
      const res = await fetch(`/api/readings/${encodeURIComponent(r.id)}`, { method: "DELETE" })
      if (!res.ok) throw new Error(await errorOf(res, "删除失败"))
      await onRefresh()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setRemoving(null)
    }
  }

  return (
    <div>
      <h1 style={h1Style}>朗读</h1>
      <ReadingImport
        onImported={r => {
          onRefresh()
          onOpen(r.id)
        }}
      />
      {error && (
        <div className="alert-banner alert-red" role="alert">
          {error}
        </div>
      )}
      <section className="card">
        <div className="dash-card-head">
          <h3>我的文章</h3>
          <span className="muted">{loading ? "加载中…" : `共 ${readings.length} 篇`}</span>
        </div>
        {!loading && readings.length === 0 && (
          <p className="muted" style={{ margin: 0 }}>
            还没有文章。粘贴或拖入书页照片，识别后就能逐句朗读。
          </p>
        )}
        <div className="rd-rows">
          {readings.map(r => {
            const { paras, sents } = counts(r)
            return (
              <div key={r.id} className="rd-row">
                <button type="button" className="rd-row-main" onClick={() => onOpen(r.id)}>
                  <span className="rd-row-title">{r.title}</span>
                  <span className="muted">
                    {paras} 段 · {sents} 句 · {relativeTime(r.createdAt)}
                  </span>
                </button>
                <button
                  type="button"
                  className="icon-btn danger"
                  aria-label={`删除文章：${r.title}`}
                  title="删除"
                  disabled={removing === r.id}
                  onClick={() => remove(r)}
                >
                  <Trash size={18} aria-hidden="true" />
                </button>
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}
