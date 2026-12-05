import { randomUUID } from "node:crypto"
import { promises as fs } from "node:fs"
import path from "node:path"
import { resolveConfig } from "@/lib/config"
import { Reading, ReadingBlock } from "@/lib/domain/types"
import { ChatProvider, getChat } from "@/lib/providers/types"
import { read, update } from "@/lib/store/json-store"

export interface OcrLine {
  text: string
  score: number
  box: [number, number, number, number]
}

export interface OcrPage {
  width: number
  height: number
  lines: OcrLine[]
}

export interface PageRegion {
  top: number
  height: number
  width: number
}

export interface DraftBlock {
  kind: "heading" | "paragraph"
  text: string
}

export interface ReadingPatchBlock {
  id: string
  kind: "heading" | "paragraph"
  text: string
}

export class ReadingValidationError extends Error {}

const OCR_UNREACHABLE = "文字识别服务未启动，请在设置中检查 OCR 地址"
const MAX_IMAGES = 10
const MAX_IMAGE_BYTES = 15 * 1024 * 1024
const IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }
const LETTER = /[A-Za-z]/
const HEADER_NUMBER = /^(?:\d+|[ivxlcdm]+)$/i
const HEADER_LIKE = /^\d+\s+\S/
const CHAT_SYSTEM =
  "You reconstruct English book pages from OCR output. The user message is a JSON array of text lines in reading order. " +
  "Return ONLY a JSON array of strings: one entry per paragraph with line breaks removed and hyphenation repaired, " +
  "running headers and page numbers removed, and each heading as its own short entry. " +
  "No markdown fences, no object wrapper, no explanations."

const ABBREVIATIONS = new Set([
  "Mr", "Mrs", "Ms", "Dr", "Prof", "Sr", "Jr", "St", "Mt", "Ft", "Capt", "Col", "Gen", "Lt", "Maj", "Sgt", "Rev", "Hon",
  "Sen", "Rep", "Gov", "Pres", "Fig", "Figs", "Ref", "Refs", "Vol", "Vols", "Ch", "Sec", "Pt", "Eq", "Ex", "App", "Approx",
  "Vs", "Cf", "Ca", "Circa",
  "Jan", "Feb", "Mar", "Apr", "Jun", "Jul", "Aug", "Sep", "Sept", "Oct", "Nov", "Dec",
])

const ABBREVIATIONS_BEFORE_DIGIT = new Set([
  ...[...ABBREVIATIONS].map(w => w.toLowerCase()),
  "no", "nos", "p", "pp", "secs", "pts", "eqs", "chs", "appx", "n", "nn",
])

const segmenter = new Intl.Segmenter("en", { granularity: "sentence" })

export async function runOcr(image: Buffer, mime: string, baseUrl: string, fetchImpl?: typeof fetch, timeoutMs = 60000): Promise<OcrPage> {
  const form = new FormData()
  form.append("file", new Blob([new Uint8Array(image)], { type: mime }), `page.${IMAGE_TYPES[mime] ?? "jpg"}`)
  let res: Response
  try {
    res = await (fetchImpl ?? fetch)(`${baseUrl.replace(/\/$/, "")}/ocr`, { method: "POST", body: form, signal: AbortSignal.timeout(timeoutMs) })
  } catch {
    throw new Error(OCR_UNREACHABLE)
  }
  if (!res.ok) throw new Error(OCR_UNREACHABLE)
  let data: Partial<OcrPage>
  try {
    data = (await res.json()) as Partial<OcrPage>
  } catch {
    throw new Error(OCR_UNREACHABLE)
  }
  if (!data || !Array.isArray(data.lines)) throw new Error(OCR_UNREACHABLE)
  return { width: Number(data.width) || 0, height: Number(data.height) || 0, lines: data.lines }
}

function median(values: number[]): number {
  if (!values.length) return 0
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

function medianHeight(lines: OcrLine[]): number {
  return median(lines.map(l => l.box[3] - l.box[1]).filter(h => h > 0))
}

function layoutPages(pages: OcrPage[]): { lines: OcrLine[]; regions: PageRegion[] } {
  const lines: OcrLine[] = []
  const regions: PageRegion[] = []
  let top = 0
  pages.forEach((page, i) => {
    if (i > 0) top += pages[i - 1].height + 2 * (medianHeight(page.lines) || medianHeight(pages[i - 1].lines))
    regions.push({ top, height: page.height, width: page.width })
    for (const line of page.lines) {
      lines.push({ ...line, box: [line.box[0], line.box[1] + top, line.box[2], line.box[3] + top] })
    }
  })
  return { lines, regions }
}

export function mergeOcrPages(pages: OcrPage[]): OcrLine[] {
  return layoutPages(pages).lines
}

function cleanLine(text: string): string {
  return text.replace(/\s+([,.!?;:])/g, "$1").replace(/\s+/g, " ").trim()
}

function inTopBand(y0: number, regions: PageRegion[]): boolean {
  for (let i = regions.length - 1; i >= 0; i--) {
    if (regions[i].top <= y0) return y0 - regions[i].top < 0.08 * regions[i].height
  }
  return false
}

function joinLines(list: { text: string }[]): string {
  let out = ""
  for (const l of list) {
    if (!out) out = l.text
    else if (/[A-Za-z]-$/.test(out)) out = out.slice(0, -1) + l.text
    else out = `${out} ${l.text}`
  }
  return out.trim()
}

export function normalizeHeuristic(lines: OcrLine[], regions?: PageRegion[]): DraftBlock[] {
  const kept = lines
    .map(l => ({ text: cleanLine(l.text), box: l.box }))
    .filter(l => LETTER.test(l.text) && l.box[3] > l.box[1])
  if (!kept.length) return []
  const bands = regions?.length ? regions : [{ top: 0, height: Math.max(...kept.map(l => l.box[3])) / 0.92, width: 0 }]
  const width = Math.max(0, ...bands.map(b => b.width), ...kept.map(l => l.box[2])) || 1
  const lineHeight = median(kept.map(l => l.box[3] - l.box[1]))
  const body = kept.filter(l => !(inTopBand(l.box[1], bands) && (HEADER_NUMBER.test(l.text) || HEADER_LIKE.test(l.text))))
  const blocks: DraftBlock[] = []
  let para: typeof kept = []
  let paraX0 = 0
  let afterHeading = false
  const flush = () => {
    const text = joinLines(para)
    if (text) blocks.push({ kind: "paragraph", text })
    para = []
  }
  for (const l of body) {
    const h = l.box[3] - l.box[1]
    if (h >= 1.25 * lineHeight && l.box[2] - l.box[0] < 0.6 * width) {
      flush()
      blocks.push({ kind: "heading", text: l.text })
      afterHeading = true
      continue
    }
    const prev = para[para.length - 1]
    const indent = prev ? l.box[0] - paraX0 : 0
    const gap = prev ? l.box[1] - prev.box[3] : 0
    if (!prev || afterHeading || indent > 0.012 * width || gap > 0.6 * lineHeight) {
      flush()
      para = [l]
      paraX0 = l.box[0]
    } else {
      para.push(l)
    }
    afterHeading = false
  }
  flush()
  return blocks
}

function parseChatDrafts(raw: string): string[] {
  const t = raw.trim().replace(/^```(?:json)?\s*|\s*```$/g, "").trim()
  const s = t.indexOf("[")
  const e = t.lastIndexOf("]")
  const j = JSON.parse(s >= 0 && e > s ? t.slice(s, e + 1) : t) as unknown
  if (!Array.isArray(j) || !j.every(x => typeof x === "string" && x.trim())) throw new Error("OCR 整理结果格式错误")
  return j.map(x => x.trim())
}

export async function normalizeWithChat(lines: OcrLine[], chat: ChatProvider): Promise<DraftBlock[]> {
  const texts = lines.map(l => cleanLine(l.text)).filter(t => LETTER.test(t))
  if (!texts.length) return []
  const raw = await chat.chat(CHAT_SYSTEM, [{ role: "user", content: JSON.stringify(texts) }])
  const out = parseChatDrafts(raw)
  const inputLen = texts.reduce((n, t) => n + t.length, 0)
  const outputLen = out.reduce((n, t) => n + t.length, 0)
  if (outputLen < 0.5 * inputLen || outputLen > 2 * inputLen) throw new Error("OCR 整理结果长度异常")
  return out.map(text => ({ kind: "paragraph", text }))
}

function isAbbreviationBreak(prev: string, next: string): boolean {
  const m = /([A-Za-z][A-Za-z.]*)\.$/.exec(prev)
  if (!m || !next) return false
  const word = m[1]
  if (/^\d/.test(next)) return ABBREVIATIONS_BEFORE_DIGIT.has(word.toLowerCase())
  if (/^[A-Z]/.test(next)) return word !== "I" && (ABBREVIATIONS.has(word) || /^[A-Z]$/.test(word))
  return false
}

export function splitSentences(text: string): string[] {
  const out: string[] = []
  for (const { segment } of segmenter.segment(text)) {
    const s = segment.trim()
    const prev = out[out.length - 1]
    if (prev && isAbbreviationBreak(prev, s)) out[out.length - 1] = `${prev} ${s}`
    else out.push(s)
  }
  return out.filter(s => LETTER.test(s))
}

function looksLikeTitle(text: string): boolean {
  const core = text.replace(/["'”’)\]]+$/, "")
  return text.length < 60 && !/[.?!]$/.test(core) && /^[A-Z]/.test(text)
}

export function buildBlocks(drafts: DraftBlock[], fromChat = false): ReadingBlock[] {
  const out: ReadingBlock[] = []
  for (const d of drafts) {
    const text = d.text.trim()
    if (!text) continue
    if (fromChat ? looksLikeTitle(text) : d.kind === "heading") {
      out.push({ id: randomUUID(), kind: "heading", text })
      continue
    }
    const sentences = splitSentences(text).map(s => ({ id: randomUUID(), text: s }))
    if (sentences.length) out.push({ id: randomUUID(), kind: "paragraph", sentences })
  }
  return out
}

function titleOf(title: string | undefined, blocks: ReadingBlock[]): string {
  const given = title?.trim()
  if (given) return given
  const heading = blocks.find((b): b is Extract<ReadingBlock, { kind: "heading" }> => b.kind === "heading")
  if (heading) return heading.text
  const para = blocks.find((b): b is Extract<ReadingBlock, { kind: "paragraph" }> => b.kind === "paragraph")
  const text = para?.sentences.map(s => s.text).join(" ") ?? ""
  return text.length > 30 ? `${text.slice(0, 30)}…` : text
}

export function readingImageDir(id: string): string {
  return path.join(process.env.DATA_DIR ?? path.join(process.cwd(), "data"), "readings", id)
}

export async function listReadings(): Promise<Reading[]> {
  return (await read<Reading>("readings")).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function getReading(id: string): Promise<Reading | undefined> {
  return (await read<Reading>("readings")).find(r => r.id === id)
}

export async function createReading(
  input: { title?: string; images: { name: string; data: Buffer; mime: string }[] },
  deps: { ocr?: (image: Buffer, mime: string) => Promise<OcrPage>; chat?: ChatProvider } = {}
): Promise<Reading> {
  if (!input.images.length) throw new ReadingValidationError("请至少选择一张图片")
  if (input.images.length > MAX_IMAGES) throw new ReadingValidationError(`最多只能导入 ${MAX_IMAGES} 张图片`)
  for (const img of input.images) {
    if (!IMAGE_TYPES[img.mime]) throw new ReadingValidationError("仅支持 JPG、PNG、WebP 格式的图片")
    if (img.data.length > MAX_IMAGE_BYTES) throw new ReadingValidationError("单张图片不能超过 15MB")
  }
  const ocr =
    deps.ocr ??
    (async (image: Buffer, mime: string) => runOcr(image, mime, (await resolveConfig()).ocr.baseUrl))
  const pages: OcrPage[] = []
  for (const img of input.images) pages.push(await ocr(img.data, img.mime))
  const { lines, regions } = layoutPages(pages)
  let drafts: DraftBlock[]
  let fromChat = true
  try {
    drafts = await normalizeWithChat(lines, deps.chat ?? (await getChat()))
  } catch {
    drafts = normalizeHeuristic(lines, regions)
    fromChat = false
  }
  const blocks = buildBlocks(drafts, fromChat)
  if (!blocks.length) throw new ReadingValidationError("没有识别到文字，请换一张更清晰的图片")
  const id = randomUUID()
  const dir = readingImageDir(id)
  await fs.mkdir(dir, { recursive: true })
  const images = input.images.map((img, i) => `${i + 1}.${IMAGE_TYPES[img.mime]}`)
  for (const [i, img] of input.images.entries()) await fs.writeFile(path.join(dir, images[i]), img.data)
  const reading: Reading = {
    id,
    title: titleOf(input.title, blocks),
    lang: "en",
    createdAt: new Date().toISOString(),
    images,
    blocks,
  }
  await update<Reading>("readings", d => [...d, reading])
  return reading
}

export async function updateReading(
  id: string,
  patch: { title?: string; blocks?: ReadingPatchBlock[] }
): Promise<Reading> {
  const target = await getReading(id)
  if (!target) throw new Error("文章不存在")
  const next: Reading = { ...target }
  if (patch.title !== undefined) {
    const title = String(patch.title).trim()
    if (!title) throw new ReadingValidationError("标题不能为空")
    next.title = title
  }
  if (patch.blocks !== undefined) {
    if (!Array.isArray(patch.blocks)) throw new ReadingValidationError("blocks 格式错误")
    const edits = new Map<string, ReadingPatchBlock>()
    for (const b of patch.blocks) {
      if (!b || typeof b.id !== "string" || typeof b.text !== "string") throw new ReadingValidationError("blocks 格式错误")
      edits.set(b.id, b)
    }
    next.blocks = target.blocks.map(b => {
      const edit = edits.get(b.id)
      if (!edit) return b
      const text = edit.text.trim()
      if (!text) throw new ReadingValidationError("文本不能为空")
      return b.kind === "heading"
        ? { ...b, text }
        : { ...b, sentences: splitSentences(text).map(s => ({ id: randomUUID(), text: s })) }
    })
  }
  await update<Reading>("readings", d => d.map(r => (r.id === id ? next : r)))
  return next
}

export async function deleteReading(id: string): Promise<void> {
  if (!(await getReading(id))) throw new Error("文章不存在")
  await update<Reading>("readings", d => d.filter(r => r.id !== id))
  await fs.rm(readingImageDir(id), { recursive: true, force: true })
}
