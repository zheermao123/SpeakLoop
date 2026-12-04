"use client"

import { CaretLeft, CaretRight } from "@phosphor-icons/react"
import { useState } from "react"

export default function ReadingImages({ readingId, images }: { readingId: string; images: string[] }) {
  const [page, setPage] = useState(0)
  const index = Math.min(page, Math.max(0, images.length - 1))
  const name = images[index]
  if (!name) return null
  const src = `/api/readings/${encodeURIComponent(readingId)}/images/${encodeURIComponent(name)}`
  return (
    <aside className="rd-images" aria-label="原图">
      <a className="rd-image-frame" href={src} target="_blank" rel="noreferrer">
        <img src={src} alt={`原图第 ${index + 1} 页`} />
      </a>
      <div className="rd-image-nav">
        <button type="button" className="icon-btn" aria-label="上一页" disabled={index === 0} onClick={() => setPage(index - 1)}>
          <CaretLeft size={16} weight="bold" aria-hidden="true" />
        </button>
        <span className="muted mono">
          {index + 1} / {images.length}
        </span>
        <button
          type="button"
          className="icon-btn"
          aria-label="下一页"
          disabled={index >= images.length - 1}
          onClick={() => setPage(index + 1)}
        >
          <CaretRight size={16} weight="bold" aria-hidden="true" />
        </button>
      </div>
    </aside>
  )
}
