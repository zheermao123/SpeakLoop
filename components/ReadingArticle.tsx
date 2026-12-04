"use client"

import { SpeakerHigh } from "@phosphor-icons/react"
import { type MouseEvent, type RefObject, useEffect, useRef, useState } from "react"
import WordText from "@/components/WordText"
import { ReadingBlock } from "@/lib/domain/types"

export type ReadingUnit = { id: string; text: string; blockId: string; kind: "heading" | "sentence" }

export function buildUnits(blocks: ReadingBlock[]): ReadingUnit[] {
  const units: ReadingUnit[] = []
  for (const block of blocks) {
    if (block.kind === "heading") {
      units.push({ id: block.id, text: block.text, blockId: block.id, kind: "heading" })
    } else {
      for (const s of block.sentences) units.push({ id: s.id, text: s.text, blockId: block.id, kind: "sentence" })
    }
  }
  return units
}

type HoverButton = { id: string; left: number; top: number }

export default function ReadingArticle({
  containerRef,
  blocks,
  blockUnits,
  currentId,
  editing,
  drafts,
  activeWord,
  onDraft,
  onWordClick,
  onPlayUnits,
  onMouseUp,
  onKeyUp,
}: {
  containerRef: RefObject<HTMLElement | null>
  blocks: ReadingBlock[]
  blockUnits: Map<string, ReadingUnit[]>
  currentId: string | null
  editing: boolean
  drafts: Record<string, string>
  activeWord?: string
  onDraft: (id: string, text: string) => void
  onWordClick: (sentence: string) => (word: string, el: HTMLSpanElement) => void
  onPlayUnits: (units: ReadingUnit[]) => void
  onMouseUp: () => void
  onKeyUp: () => void
}) {
  const [hoverButton, setHoverButton] = useState<HoverButton | null>(null)
  const hoverEl = useRef<HTMLSpanElement | null>(null)

  function positionOf(el: HTMLSpanElement): { left: number; top: number } {
    const range = document.createRange()
    range.selectNodeContents(el)
    const rects = range.getClientRects()
    range.detach()
    const last = rects[rects.length - 1]
    if (!last) return { left: 0, top: 0 }
    return { left: Math.min(last.right + 4, window.innerWidth - 30), top: last.top + (last.height - 24) / 2 }
  }

  useEffect(() => {
    const update = () => {
      const el = hoverEl.current
      if (!el) return
      setHoverButton(prev => (prev ? { ...prev, ...positionOf(el) } : prev))
    }
    window.addEventListener("scroll", update, { passive: true })
    return () => window.removeEventListener("scroll", update)
  }, [])

  function showButton(e: MouseEvent<HTMLSpanElement>, id: string) {
    hoverEl.current = e.currentTarget
    setHoverButton({ id, ...positionOf(e.currentTarget) })
  }

  function hideButton(e: MouseEvent<HTMLSpanElement>) {
    const next = e.relatedTarget
    if (next instanceof Element && next.closest(".rd-sentence-btn")) return
    hoverEl.current = null
    setHoverButton(null)
  }

  const hoveredUnit = hoverButton ? [...blockUnits.values()].flat().find(u => u.id === hoverButton.id) : undefined

  return (
    <article className="rd-article" ref={containerRef} onMouseUp={onMouseUp} onKeyUp={onKeyUp}>
      {blocks.map(block => {
        const owned = blockUnits.get(block.id) ?? []
        const playing = owned.some(u => u.id === currentId)
        if (block.kind === "heading") {
          return (
            <div key={block.id} className={"rd-heading" + (playing ? " playing" : "")} data-unit-id={block.id}>
              {editing ? (
                <input
                  className="input rd-edit-heading"
                  aria-label="标题"
                  value={drafts[block.id] ?? ""}
                  onChange={e => onDraft(block.id, e.target.value)}
                />
              ) : (
                <>
                  <button type="button" className="icon-btn rd-unit-btn" aria-label="朗读标题" onClick={() => onPlayUnits(owned)}>
                    <SpeakerHigh size={16} weight="fill" aria-hidden="true" />
                  </button>
                  <h2 className="rd-heading-text">
                    <WordText text={block.text} onWordClick={onWordClick(block.text)} activeWord={activeWord} />
                  </h2>
                </>
              )}
            </div>
          )
        }
        const text = drafts[block.id] ?? ""
        return (
          <div key={block.id} className={"rd-paragraph" + (playing ? " playing" : "")}>
            {editing ? (
              <textarea
                className="input rd-edit-text"
                aria-label="段落"
                rows={Math.max(2, Math.ceil(text.length / 60))}
                value={text}
                onChange={e => onDraft(block.id, e.target.value)}
              />
            ) : block.sentences.length === 0 ? null : (
              <>
                <div className="rd-gutter">
                  <button type="button" className="icon-btn rd-unit-btn" aria-label="朗读本段" onClick={() => onPlayUnits(owned)}>
                    <SpeakerHigh size={16} weight="fill" aria-hidden="true" />
                  </button>
                </div>
                <p className="rd-paragraph-text">
                  {block.sentences.map((s, i) => {
                    const unit = owned[i]
                    if (!unit) return null
                    return (
                      <span
                        key={s.id}
                        className={"rd-sentence" + (unit.id === currentId ? " playing" : "")}
                        data-unit-id={unit.id}
                        onMouseEnter={e => showButton(e, unit.id)}
                        onMouseLeave={hideButton}
                        onClick={e => {
                          const target = e.target as HTMLElement
                          if (target.closest("button") || target.closest(".word-chip")) return
                          if (window.getSelection()?.isCollapsed === false) return
                          onPlayUnits([unit])
                        }}
                      >
                        <WordText text={s.text} onWordClick={onWordClick(s.text)} activeWord={activeWord} />{" "}
                      </span>
                    )
                  })}
                </p>
              </>
            )}
          </div>
        )
      })}
      {hoverButton && hoveredUnit && !editing && (
        <button
          type="button"
          className="icon-btn rd-sentence-btn"
          aria-label="朗读本句"
          style={{ left: hoverButton.left, top: hoverButton.top }}
          onClick={() => onPlayUnits([hoveredUnit])}
        >
          <SpeakerHigh size={12} weight="fill" aria-hidden="true" />
        </button>
      )}
    </article>
  )
}
