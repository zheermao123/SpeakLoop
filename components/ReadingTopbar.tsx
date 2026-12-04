"use client"

import { CaretLeft, Images, Pause, PencilSimple, Play, SkipBack, SkipForward, Trash } from "@phosphor-icons/react"
import ReadingTitle from "@/components/ReadingTitle"
import { Reading } from "@/lib/domain/types"
import { relativeTime } from "@/lib/format"

export type ReaderStatus = { currentId: string | null; playing: boolean; synth: { id: string; seconds: number } | null }

export default function ReadingTopbar({
  reading,
  sentenceCount,
  unitCount,
  status,
  pausedAt,
  progress,
  editing,
  saving,
  imagesOn,
  error,
  notice,
  onBack,
  onSaveTitle,
  onToggle,
  onStep,
  onPregenerate,
  onToggleImages,
  onStartEdit,
  onSave,
  onCancelEdit,
  onRemove,
}: {
  reading: Reading
  sentenceCount: number
  unitCount: number
  status: ReaderStatus
  pausedAt: number | null
  progress: { done: number; total: number } | null
  editing: boolean
  saving: boolean
  imagesOn: boolean
  error: string
  notice: string
  onBack: () => void
  onSaveTitle: (title: string) => Promise<void>
  onToggle: () => void
  onStep: (delta: number) => void
  onPregenerate: () => void
  onToggleImages: () => void
  onStartEdit: () => void
  onSave: () => void
  onCancelEdit: () => void
  onRemove: () => void
}) {
  const paras = reading.blocks.filter(b => b.kind === "paragraph").length
  const hasImages = reading.images.length > 0
  const canStep = unitCount > 0 && (status.playing || pausedAt !== null)
  const playLabel = status.playing ? "暂停" : pausedAt !== null ? "继续" : "播放全文"
  const message = error || notice
  return (
    <div className="card rd-topbar">
      <div className="rd-title-row">
        <button type="button" className="btn btn-plain rd-back" onClick={onBack}>
          <CaretLeft size={14} weight="bold" aria-hidden="true" />
          返回
        </button>
        <ReadingTitle title={reading.title} onSave={onSaveTitle} />
        <span className="muted rd-meta">
          {paras} 段 · {sentenceCount} 句 · {relativeTime(reading.createdAt)}
        </span>
      </div>
      {editing ? (
        <div className="rd-controls">
          <button type="button" className="btn" disabled={saving} onClick={onSave}>
            {saving ? "保存中…" : "保存修改"}
          </button>
          <button type="button" className="btn btn-secondary" disabled={saving} onClick={onCancelEdit}>
            取消
          </button>
          <span className="muted">段落文本会重新按句切分</span>
        </div>
      ) : (
        <div className="rd-controls">
          <button type="button" className="icon-btn" aria-label="上一句" title="上一句" disabled={!canStep} onClick={() => onStep(-1)}>
            <SkipBack size={18} weight="fill" aria-hidden="true" />
          </button>
          <button type="button" className="btn rd-play" disabled={unitCount === 0} onClick={onToggle}>
            {status.playing ? <Pause size={16} weight="fill" aria-hidden="true" /> : <Play size={16} weight="fill" aria-hidden="true" />}
            {playLabel}
          </button>
          <button type="button" className="icon-btn" aria-label="下一句" title="下一句" disabled={!canStep} onClick={() => onStep(1)}>
            <SkipForward size={18} weight="fill" aria-hidden="true" />
          </button>
          {status.synth && (
            <span className="rd-status" role="status" aria-live="polite">
              <span className="rd-spinner" aria-hidden="true" />
              合成中 {status.synth.seconds}s
            </span>
          )}
          <span className="grow" />
          {progress && (
            <span className="rd-status" role="status">
              预生成 {progress.done}/{progress.total}
            </span>
          )}
          <button type="button" className="btn btn-secondary rd-btn-sm" disabled={unitCount === 0} onClick={onPregenerate}>
            {progress ? "取消预生成" : "预生成全文"}
          </button>
          {hasImages && (
            <button
              type="button"
              className={"btn btn-secondary rd-btn-sm" + (imagesOn ? " rd-on" : "")}
              aria-pressed={imagesOn}
              onClick={onToggleImages}
            >
              <Images size={16} aria-hidden="true" />
              原图
            </button>
          )}
          <button type="button" className="btn btn-secondary rd-btn-sm" aria-pressed={editing} onClick={onStartEdit}>
            <PencilSimple size={16} aria-hidden="true" />
            编辑
          </button>
          <button type="button" className="icon-btn danger" aria-label="删除文章" title="删除" onClick={onRemove}>
            <Trash size={18} aria-hidden="true" />
          </button>
        </div>
      )}
      {message && (
        <p className={error ? "rd-error" : "rd-notice"} role={error ? "alert" : "status"}>
          {message}
        </p>
      )}
      <p className="rd-hint">点击句子朗读 · 段落左侧按钮连播整段 · 划选文字可播放选中内容</p>
    </div>
  )
}
