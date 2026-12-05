"use client"

import { Pencil, Trash } from "@phosphor-icons/react"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { ScenarioIconPicker, ScenarioTile } from "@/components/ScenarioIcon"
import { Scenario } from "@/lib/domain/types"
import { ScenarioIconKey, scenarioIconKey } from "@/lib/scenario-icons"
import { TTS_VOICES } from "@/lib/voices"

const fieldStyle = { backgroundColor: "#ffffff", border: "1px solid rgba(0, 0, 0, 0.08)", borderRadius: 12 }

async function errorOf(r: Response, fallback: string) {
  const j = (await r.json().catch(() => ({}))) as { error?: string }
  return j.error ?? `${fallback} (${r.status})`
}

export default function ScenariosPage() {
  const router = useRouter()
  const [list, setList] = useState<Scenario[]>([])
  const [description, setDescription] = useState("")
  const [draft, setDraft] = useState<Scenario | null>(null)
  const [goalsText, setGoalsText] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [picking, setPicking] = useState<string | null>(null)
  const [editing, setEditing] = useState<Scenario | null>(null)
  const [editGoals, setEditGoals] = useState("")
  const [editVoice, setEditVoice] = useState("Aiden")

  const load = () => fetch("/api/scenarios").then(r => r.json()).then(setList).catch(() => {})
  useEffect(() => { load() }, [])

  async function startPractice(scenarioId: string) {
    setError("")
    try {
      const r = await fetch("/api/sessions", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenarioId }),
      })
      if (!r.ok) throw new Error(`创建练习失败 (${r.status})`)
      const s = await r.json()
      if (!s?.id) throw new Error("创建练习失败：无效响应")
      router.push(`/practice/${s.id}`)
    } catch (e) {
      setError((e as Error).message)
    }
  }

  async function genDraft() {
    setBusy(true); setError("")
    try {
      const r = await fetch("/api/scenarios/draft", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ description }),
      })
      if (!r.ok) throw new Error(`草稿生成失败 (${r.status})`)
      const d: Scenario = await r.json()
      setDraft(d)
      setGoalsText(d.goals.join("\n"))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function saveDraft() {
    if (!draft) return
    setBusy(true); setError("")
    try {
      const r = await fetch("/api/scenarios", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: draft.title, persona: draft.persona,
          personaZh: draft.personaZh?.trim() || undefined,
          goals: goalsText.split("\n").map(s => s.trim()).filter(Boolean),
          difficulty: draft.difficulty,
          icon: draft.icon,
        }),
      })
      if (!r.ok) throw new Error(await errorOf(r, "保存失败"))
      const saved = await r.json()
      if (!saved?.id) throw new Error("保存失败：无效响应")
      setDraft(null)
      setDescription("")
      await load()
      await startPractice(saved.id)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function removeScenario(s: Scenario) {
    if (!window.confirm(`删除场景「${s.title}」？\n已有练习记录会保留，但该场景未完成的练习无法继续。`)) return
    setBusy(true); setError("")
    try {
      const r = await fetch(`/api/scenarios/${s.id}`, { method: "DELETE" })
      if (!r.ok) throw new Error(await errorOf(r, "删除失败"))
      setPicking(null)
      await load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function changeIcon(s: Scenario, icon: ScenarioIconKey) {
    setError("")
    try {
      const r = await fetch(`/api/scenarios/${s.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ icon }),
      })
      if (!r.ok) throw new Error(await errorOf(r, "图标保存失败"))
      setPicking(null)
      await load()
    } catch (e) {
      setError((e as Error).message)
    }
  }

  function openEdit(s: Scenario) {
    setEditing(s)
    setEditGoals(s.goals.join("\n"))
    setEditVoice(s.voice && (TTS_VOICES as readonly string[]).includes(s.voice) ? s.voice : "Aiden")
    setError("")
  }

  async function saveEdit() {
    if (!editing) return
    setBusy(true); setError("")
    try {
      const r = await fetch(`/api/scenarios/${editing.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: editing.title,
          persona: editing.persona,
          personaZh: editing.personaZh?.trim() ?? "",
          goals: editGoals.split("\n").map(s => s.trim()).filter(Boolean),
          difficulty: editing.difficulty,
          voice: editVoice,
        }),
      })
      if (!r.ok) throw new Error(await errorOf(r, "保存失败"))
      setEditing(null)
      await load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <h1 style={{ margin: "0 0 20px", fontSize: 28, fontWeight: 700, letterSpacing: "-0.02em" }}>选择场景</h1>
      {error && <div className="card"><span className="muted">{error}</span></div>}
      {list.map(s => {
        const iconKey = scenarioIconKey(s)
        const open = picking === s.id
        return (
          <div key={s.id} className="card scen-card">
            {s.builtin ? (
              <ScenarioTile iconKey={iconKey} />
            ) : (
              <button
                type="button"
                className="scen-icon-btn"
                aria-label="更换图标"
                title="更换图标"
                aria-expanded={open}
                onClick={() => setPicking(open ? null : s.id)}
              >
                <ScenarioTile iconKey={iconKey} />
              </button>
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span style={{ fontWeight: 700, fontSize: 16 }}>{s.title}</span>
                <span className="chip" style={{ flexShrink: 0 }}>{s.builtin ? "内置" : "自定义"}</span>
              </div>
              <div className="muted" style={{ marginTop: 3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {s.personaZh || s.persona}
              </div>
            </div>
            <span className="chip" style={{ flexShrink: 0 }}>{s.difficulty}</span>
            {!s.builtin && (
              <>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`编辑场景：${s.title}`}
                  title="编辑场景"
                  aria-expanded={editing?.id === s.id}
                  disabled={busy}
                  onClick={() => (editing?.id === s.id ? setEditing(null) : openEdit(s))}
                >
                  <Pencil size={18} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="icon-btn danger"
                  aria-label={`删除场景：${s.title}`}
                  title="删除场景"
                  disabled={busy}
                  onClick={() => removeScenario(s)}
                >
                  <Trash size={18} aria-hidden="true" />
                </button>
              </>
            )}
            <button
              className="btn"
              style={{ minHeight: 36, padding: "0 18px", borderRadius: 999, fontSize: 13, flexShrink: 0 }}
              disabled={busy}
              onClick={() => startPractice(s.id)}
            >
              开始练习
            </button>
            {open && (
              <div className="scen-picker-row">
                <ScenarioIconPicker value={iconKey} onChange={icon => changeIcon(s, icon)} />
              </div>
            )}
            {editing?.id === s.id && (
              <div style={{ flexBasis: "100%", marginTop: 4 }}>
                <label className="field">标题 <span className="req">*</span></label>
                <input className="input" style={fieldStyle} value={editing.title} onChange={e => setEditing({ ...editing, title: e.target.value })} />
                <label className="field">AI 角色设定（英文） <span className="req">*</span></label>
                <textarea className="input" style={fieldStyle} rows={2} value={editing.persona}
                  onChange={e => setEditing({ ...editing, persona: e.target.value })} />
                <label className="field">中文翻译（选填）</label>
                <textarea className="input" style={fieldStyle} rows={2} value={editing.personaZh ?? ""}
                  onChange={e => setEditing({ ...editing, personaZh: e.target.value })} />
                <label className="field">练习目标（每行一个，英文） <span className="req">*</span></label>
                <textarea className="input" style={fieldStyle} rows={3} value={editGoals}
                  onChange={e => setEditGoals(e.target.value)} />
                <label className="field">难度</label>
                <select className="input" style={fieldStyle} value={editing.difficulty}
                  onChange={e => setEditing({ ...editing, difficulty: e.target.value as Scenario["difficulty"] })}>
                  <option value="easy">easy</option><option value="medium">medium</option><option value="hard">hard</option>
                </select>
                <label className="field">音色</label>
                <select className="input" style={fieldStyle} value={editVoice} onChange={e => setEditVoice(e.target.value)}>
                  {TTS_VOICES.map(v => <option key={v} value={v}>{v}</option>)}
                </select>
                <div className="row mt-2">
                  <button className="btn" disabled={busy} onClick={saveEdit}>保存</button>
                  <button className="btn btn-secondary" onClick={() => setEditing(null)}>取消</button>
                </div>
              </div>
            )}
          </div>
        )
      })}
      <h3 style={{ margin: "28px 0 12px", fontSize: 20, letterSpacing: "-0.02em" }}>自定义场景</h3>
      <div className="card">
        <label className="field">场景描述 <span className="req">*</span></label>
        <textarea className="input" style={fieldStyle} rows={2} placeholder="用中文描述场景，如：和外国客户谈判交期"
          value={description} onChange={e => setDescription(e.target.value)} />
        <button className="btn mt-2" disabled={busy || !description.trim()} onClick={genDraft}>
          生成草稿
        </button>
        {draft && (
          <div className="mt-3">
            <label className="field">标题 <span className="req">*</span></label>
            <input className="input" style={fieldStyle} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} />
            <label className="field">图标（AI 已推荐，可更换）</label>
            <ScenarioIconPicker value={scenarioIconKey(draft)} onChange={icon => setDraft({ ...draft, icon })} />
            <label className="field">AI 角色设定（英文） <span className="req">*</span></label>
            <textarea className="input" style={fieldStyle} rows={2} value={draft.persona}
              onChange={e => setDraft({ ...draft, persona: e.target.value })} />
            <label className="field">AI 角色设定的中文翻译（选填——留空显示英文原文）</label>
            <textarea className="input" style={fieldStyle} rows={2} value={draft.personaZh ?? ""}
              onChange={e => setDraft({ ...draft, personaZh: e.target.value })} />
            <label className="field">练习目标（每行一个，英文） <span className="req">*</span></label>
            <textarea className="input" style={fieldStyle} rows={3} value={goalsText}
              onChange={e => setGoalsText(e.target.value)} />
            <label className="field">难度</label>
            <select className="input" style={fieldStyle} value={draft.difficulty}
              onChange={e => setDraft({ ...draft, difficulty: e.target.value as Scenario["difficulty"] })}>
              <option value="easy">easy</option><option value="medium">medium</option><option value="hard">hard</option>
            </select>
            <div className="row mt-2">
              <button className="btn" disabled={busy} onClick={saveDraft}>保存并开始</button>
              <button className="btn btn-secondary" onClick={() => setDraft(null)}>取消</button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
