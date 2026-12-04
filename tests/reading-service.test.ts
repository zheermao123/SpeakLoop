import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { beforeEach, expect, it } from "vitest"
import { ReadingBlock } from "@/lib/domain/types"
import { ChatProvider } from "@/lib/providers/types"
import { read } from "@/lib/store/json-store"
import {
  OcrLine,
  OcrPage,
  ReadingValidationError,
  createReading,
  deleteReading,
  getReading,
  listReadings,
  readingImageDir,
  updateReading,
} from "@/lib/services/reading"

beforeEach(() => {
  process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), "sl-test-"))
})

function line(text: string, x0: number, y0: number, x1: number, y1: number): OcrLine {
  return { text, score: 0.99, box: [x0, y0, x1, y1] }
}

const PAGE_LINES: OcrLine[] = [
  line("The Tar Pit", 320, 100, 680, 150),
  line("Large programming projects", 100, 200, 900, 220),
  line("are rarely late because of", 100, 230, 900, 250),
  line("the things we expect.", 100, 260, 600, 280),
]

function page(lines: OcrLine[] = PAGE_LINES): OcrPage {
  return { width: 1000, height: 1400, lines }
}

function fakeOcr(pages: OcrPage[], seen: { mime: string; size: number }[] = []) {
  let i = 0
  return async (image: Buffer, mime: string) => {
    seen.push({ mime, size: image.length })
    const p = pages[Math.min(i++, pages.length - 1)]
    return p
  }
}

function failingChat(): ChatProvider {
  return {
    async chat() {
      throw new Error("chat down")
    },
    async chatStream() {
      return ""
    },
  }
}

function jsonChat(reply: string): ChatProvider {
  return {
    async chat() {
      return reply
    },
    async chatStream() {
      return reply
    },
  }
}

function paragraphText(blocks: ReadingBlock[], i: number): string {
  const b = blocks[i]
  return b && b.kind === "paragraph" ? b.sentences.map(s => s.text).join(" ") : ""
}

async function rejection(p: Promise<unknown>): Promise<Error> {
  try {
    await p
  } catch (e) {
    return e as Error
  }
  throw new Error("expected the promise to reject")
}

const PNG = { name: "a.png", data: Buffer.from("png-bytes"), mime: "image/png" }
const JPG = { name: "b.jpg", data: Buffer.from("jpg-bytes"), mime: "image/jpeg" }
const WEBP = { name: "c.webp", data: Buffer.from("webp-bytes"), mime: "image/webp" }

it("createReading 在 chat 失败时回退启发式，保存图片并写入 readings", async () => {
  const r = await createReading({ images: [PNG] }, { ocr: fakeOcr([page()]), chat: failingChat() })
  expect(r.id).toMatch(/^[0-9a-f-]{36}$/)
  expect(r.lang).toBe("en")
  expect(r.createdAt).toBe(new Date(r.createdAt).toISOString())
  expect(r.title).toBe("The Tar Pit")
  expect(r.images).toEqual(["1.png"])
  expect(r.blocks.map(b => b.kind)).toEqual(["heading", "paragraph"])
  expect(r.blocks[0]).toMatchObject({ kind: "heading", text: "The Tar Pit" })
  expect(paragraphText(r.blocks, 1)).toBe("Large programming projects are rarely late because of the things we expect.")
  const dir = readingImageDir(r.id)
  expect(dir).toBe(path.join(process.env.DATA_DIR!, "readings", r.id))
  expect(readdirSync(dir)).toEqual(["1.png"])
  expect(readFileSync(path.join(dir, "1.png")).toString()).toBe("png-bytes")
  expect(await getReading(r.id)).toEqual(r)
  expect(await read("readings")).toEqual([r])
})

it("createReading 优先使用 chat 的整理结果", async () => {
  const chat = jsonChat('["The Tar Pit", "First paragraph. Second sentence."]')
  const r = await createReading({ images: [PNG] }, { ocr: fakeOcr([page()]), chat })
  expect(r.blocks.map(b => b.kind)).toEqual(["heading", "paragraph"])
  const para = r.blocks[1]
  expect(para.kind === "paragraph" && para.sentences.map(s => s.text)).toEqual(["First paragraph.", "Second sentence."])
})

it("createReading 按顺序逐张 OCR 并按序号与扩展名保存图片", async () => {
  const seen: { mime: string; size: number }[] = []
  const r = await createReading(
    { title: "我的文章", images: [PNG, JPG, WEBP] },
    { ocr: fakeOcr([page(), page(), page()], seen), chat: failingChat() }
  )
  expect(r.title).toBe("我的文章")
  expect(r.images).toEqual(["1.png", "2.jpg", "3.webp"])
  expect(readdirSync(readingImageDir(r.id))).toEqual(["1.png", "2.jpg", "3.webp"])
  expect(readFileSync(path.join(readingImageDir(r.id), "3.webp")).toString()).toBe("webp-bytes")
  expect(seen).toEqual([
    { mime: "image/png", size: PNG.data.length },
    { mime: "image/jpeg", size: JPG.data.length },
    { mime: "image/webp", size: WEBP.data.length },
  ])
})

it("createReading 多页合并后每页页眉都被移除", async () => {
  const headerPage = (): OcrPage => ({
    width: 1000,
    height: 1400,
    lines: [
      line("4   The Tar Pit", 100, 40, 400, 60),
      line("First line of page.", 100, 130, 900, 150),
      line("Second line of page.", 100, 160, 900, 180),
    ],
  })
  const r = await createReading({ images: [PNG, PNG] }, { ocr: fakeOcr([headerPage(), headerPage()]), chat: failingChat() })
  expect(r.blocks.map(b => b.kind)).toEqual(["paragraph", "paragraph"])
  expect(paragraphText(r.blocks, 0)).toBe("First line of page. Second line of page.")
  expect(paragraphText(r.blocks, 1)).toBe("First line of page. Second line of page.")
})

it("createReading 默认标题：无标题块时取第一段前 30 字加省略号", async () => {
  const long = Array.from({ length: 6 }, (_, i) => line(`Words of a much longer paragraph number ${i} here.`, 100, 100 + i * 30, 900, 120 + i * 30))
  const r = await createReading({ images: [PNG] }, { ocr: fakeOcr([page(long)]), chat: failingChat() })
  const full = paragraphText(r.blocks, 0)
  expect(full.length).toBeGreaterThan(30)
  expect(r.title).toBe(`${full.slice(0, 30)}…`)
  const short = await createReading({ images: [PNG] }, { ocr: fakeOcr([page([line("Short page.", 100, 100, 500, 120)])]), chat: failingChat() })
  expect(short.blocks.map(b => b.kind)).toEqual(["paragraph"])
  expect(short.title).toBe("Short page.")
  const blank = await createReading({ title: "   ", images: [PNG] }, { ocr: fakeOcr([page()]), chat: failingChat() })
  expect(blank.title).toBe("The Tar Pit")
})

it("createReading 校验图片数量、格式与大小", async () => {
  const deps = { ocr: fakeOcr([page()]), chat: failingChat() }
  const cases: [Parameters<typeof createReading>[0], string][] = [
    [{ images: [] }, "请至少选择一张图片"],
    [{ images: Array.from({ length: 11 }, () => PNG) }, "最多只能导入 10 张图片"],
    [{ images: [{ ...PNG, mime: "image/gif" }] }, "仅支持 JPG、PNG、WebP 格式的图片"],
    [{ images: [{ ...PNG, mime: "" }] }, "仅支持 JPG、PNG、WebP 格式的图片"],
    [{ images: [{ ...PNG, data: Buffer.alloc(15 * 1024 * 1024 + 1) }] }, "单张图片不能超过 15MB"],
  ]
  for (const [input, message] of cases) {
    const err = await rejection(createReading(input, deps))
    expect(err).toBeInstanceOf(ReadingValidationError)
    expect(err.message).toBe(message)
  }
  expect(await listReadings()).toEqual([])
})

it("createReading 接受 10 张图片", async () => {
  const r = await createReading({ images: Array.from({ length: 10 }, () => PNG) }, { ocr: fakeOcr([page()]), chat: failingChat() })
  expect(r.images).toEqual(["1.png", "2.png", "3.png", "4.png", "5.png", "6.png", "7.png", "8.png", "9.png", "10.png"])
})

it("createReading 单张恰好 15MB 可接受", async () => {
  const r = await createReading({ images: [{ ...PNG, data: Buffer.alloc(15 * 1024 * 1024, 1) }] }, { ocr: fakeOcr([page()]), chat: failingChat() })
  expect(readdirSync(readingImageDir(r.id))).toEqual(["1.png"])
})

it("createReading 未识别到文字时抛错且不落库不建目录", async () => {
  const err = await rejection(createReading({ images: [PNG] }, { ocr: fakeOcr([page([])]), chat: failingChat() }))
  expect(err).toBeInstanceOf(ReadingValidationError)
  expect(err.message).toBe("没有识别到文字，请换一张更清晰的图片")
  expect(await listReadings()).toEqual([])
  expect(existsSync(path.join(process.env.DATA_DIR!, "readings"))).toBe(false)
})

it("createReading OCR 抛错时原样向上传递且不落库", async () => {
  const message = "文字识别服务未启动，请在设置中检查 OCR 地址"
  const deps = {
    ocr: async () => {
      throw new Error(message)
    },
    chat: failingChat(),
  }
  await expect(createReading({ images: [PNG] }, deps)).rejects.toThrow(message)
  expect(await listReadings()).toEqual([])
})

it("listReadings 按创建时间倒序", async () => {
  const deps = { ocr: fakeOcr([page()]), chat: failingChat() }
  const a = await createReading({ images: [PNG] }, deps)
  await new Promise(r => setTimeout(r, 5))
  const b = await createReading({ images: [PNG] }, deps)
  await new Promise(r => setTimeout(r, 5))
  const c = await createReading({ images: [PNG] }, deps)
  expect((await listReadings()).map(r => r.id)).toEqual([c.id, b.id, a.id])
  expect(await getReading("nope")).toBeUndefined()
})

it("updateReading 段落改文本后重新切句并生成新句子 id，保留块 id 与顺序，忽略未知 id", async () => {
  const chat = jsonChat('["The Tar Pit", "First paragraph. Second sentence. Third sentence."]')
  const r = await createReading({ images: [PNG] }, { ocr: fakeOcr([page()]), chat })
  const [heading, para] = r.blocks
  if (para.kind !== "paragraph") throw new Error("fixture")
  const oldSentenceIds = para.sentences.map(s => s.id)
  expect(oldSentenceIds).toHaveLength(3)
  const updated = await updateReading(r.id, {
    title: "  改过的标题 ",
    blocks: [
      { id: para.id, kind: "paragraph", text: "Rewritten first. Rewritten second." },
      { id: "unknown-id", kind: "heading", text: "忽略我" },
    ],
  })
  expect(updated.title).toBe("改过的标题")
  expect(updated.id).toBe(r.id)
  expect(updated.images).toEqual(r.images)
  expect(updated.blocks.map(b => b.id)).toEqual([heading.id, para.id])
  expect(updated.blocks[0]).toEqual(heading)
  const next = updated.blocks[1]
  expect(next.kind === "paragraph" && next.sentences.map(s => s.text)).toEqual(["Rewritten first.", "Rewritten second."])
  const newIds = next.kind === "paragraph" ? next.sentences.map(s => s.id) : []
  expect(newIds).toHaveLength(2)
  expect(newIds.some(id => oldSentenceIds.includes(id))).toBe(false)
  expect(await getReading(r.id)).toEqual(updated)
})

it("updateReading 标题块只改文本，块类型不变", async () => {
  const r = await createReading({ images: [PNG] }, { ocr: fakeOcr([page()]), chat: failingChat() })
  const [heading, para] = r.blocks
  const updated = await updateReading(r.id, { blocks: [{ id: heading.id, kind: "paragraph", text: "New Heading" }] })
  expect(updated.blocks[0]).toEqual({ id: heading.id, kind: "heading", text: "New Heading" })
  expect(updated.blocks[1]).toEqual(para)
  expect(updated.title).toBe("The Tar Pit")
  const titleOnly = await updateReading(r.id, { title: "只改标题" })
  expect(titleOnly.blocks).toEqual(updated.blocks)
  expect(titleOnly.title).toBe("只改标题")
})

it("updateReading 空文本、空标题与错误形状抛出校验错误", async () => {
  const r = await createReading({ images: [PNG] }, { ocr: fakeOcr([page()]), chat: failingChat() })
  const [heading, para] = r.blocks
  const cases: [Parameters<typeof updateReading>[1], string][] = [
    [{ blocks: [{ id: heading.id, kind: "heading", text: "   " }] }, "文本不能为空"],
    [{ blocks: [{ id: para.id, kind: "paragraph", text: "" }] }, "文本不能为空"],
    [{ title: "  " }, "标题不能为空"],
    [{ blocks: "nope" } as unknown as Parameters<typeof updateReading>[1], "blocks 格式错误"],
    [{ blocks: [{ id: heading.id, kind: "heading" }] } as unknown as Parameters<typeof updateReading>[1], "blocks 格式错误"],
  ]
  for (const [patch, message] of cases) {
    const err = await rejection(updateReading(r.id, patch))
    expect(err).toBeInstanceOf(ReadingValidationError)
    expect(err.message).toBe(message)
  }
  expect(await getReading(r.id)).toEqual(r)
})

it("updateReading 文章不存在时抛错", async () => {
  await expect(updateReading("nope", { title: "x" })).rejects.toThrow("文章不存在")
})

it("deleteReading 删除记录与图片目录", async () => {
  const r = await createReading({ images: [PNG] }, { ocr: fakeOcr([page()]), chat: failingChat() })
  expect(existsSync(readingImageDir(r.id))).toBe(true)
  await deleteReading(r.id)
  expect(await getReading(r.id)).toBeUndefined()
  expect(existsSync(readingImageDir(r.id))).toBe(false)
  await expect(deleteReading(r.id)).rejects.toThrow("文章不存在")
})
