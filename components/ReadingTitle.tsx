"use client"

import { useRef, useState } from "react"

export default function ReadingTitle({ title, onSave }: { title: string; onSave: (title: string) => Promise<void> }) {
  const [draft, setDraft] = useState(title)
  const [editing, setEditing] = useState(false)
  const closed = useRef(false)

  function begin() {
    closed.current = false
    setDraft(title)
    setEditing(true)
  }

  function commit(cancelled: boolean) {
    if (closed.current) return
    closed.current = true
    setEditing(false)
    if (cancelled) return
    const value = draft.trim()
    if (value && value !== title) void onSave(value)
  }

  if (!editing) {
    return (
      <button type="button" className="rd-title" title="点击修改标题" onClick={begin}>
        {title}
      </button>
    )
  }
  return (
    <input
      className="input rd-title-input"
      aria-label="标题"
      autoFocus
      value={draft}
      onChange={e => setDraft(e.target.value)}
      onBlur={() => commit(false)}
      onKeyDown={e => {
        if (e.key === "Enter") e.currentTarget.blur()
        if (e.key === "Escape") commit(true)
      }}
    />
  )
}
