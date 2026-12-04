import { existsSync, mkdtempSync, readdirSync, unlinkSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"
import { Reading } from "@/lib/domain/types"

const chatState = vi.hoisted(() => ({ reply: "not json at all" }))

vi.mock("@/lib/providers/types", () => ({
  getChat: async () => ({
    chat: async () => chatState.reply,
    chatStream: async () => chatState.reply,
  }),
}))

const PAGE = {
  width: 1000,
  height: 1400,
  lines: [
    { text: "The Tar Pit", score: 1, box: [320, 100, 680, 150] },
    { text: "Large programming projects", score: 1, box: [100, 200, 900, 220] },
    { text: "are rarely late because of", score: 1, box: [100, 230, 900, 250] },
  ],
}

const UNREACHABLE = "文字识别服务未启动，请在设置中检查 OCR 地址"
const ocrCalls: { url: string; file: File }[] = []

function stubOcr(impl: () => Promise<Response>) {
  ocrCalls.length = 0
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown, init?: RequestInit) => {
      ocrCalls.push({ url: String(url), file: (init?.body as FormData).get("file") as File })
      return impl()
    })
  )
}

beforeEach(() => {
  process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), "sl-test-"))
  delete process.env.OCR_BASE_URL
  delete process.env.OCR_PROVIDER
  chatState.reply = "not json at all"
})

function png(name = "page.png", type = "image/png", bytes = [137, 80, 78, 71]) {
  return new File([new Uint8Array(bytes)], name, { type })
}

async function importImages(files: File[], title?: string) {
  const { POST } = await import("@/app/api/readings/import/route")
  const form = new FormData()
  for (const f of files) form.append("images", f)
  if (title !== undefined) form.set("title", title)
  const req = new Request("http://localhost/api/readings/import", { method: "POST", body: form })
  return POST(req as unknown as NextRequest)
}

async function createOne(title?: string): Promise<Reading> {
  stubOcr(async () => new Response(JSON.stringify(PAGE)))
  const res = await importImages([png()], title)
  expect(res.status).toBe(201)
  return (await res.json()) as Reading
}

async function listAll() {
  const { GET } = await import("@/app/api/readings/route")
  return (await (await GET()).json()) as Reading[]
}

async function callId(method: "GET" | "PATCH" | "DELETE", id: string, body?: unknown) {
  const route = await import("@/app/api/readings/[id]/route")
  const req = new Request(`http://localhost/api/readings/${id}`, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return route[method](req as unknown as NextRequest, { params: Promise.resolve({ id }) })
}

async function getImage(id: string, name: string) {
  const { GET } = await import("@/app/api/readings/[id]/images/[name]/route")
  const req = new Request(`http://localhost/api/readings/${id}/images/${name}`)
  return GET(req as unknown as NextRequest, { params: Promise.resolve({ id, name }) })
}

function readingDir(id: string) {
  return path.join(process.env.DATA_DIR!, "readings", id)
}

it("POST /api/readings/import 返回 201 并调用默认 OCR 地址", async () => {
  const r = await createOne("我的文章")
  expect(r.title).toBe("我的文章")
  expect(r.lang).toBe("en")
  expect(r.images).toEqual(["1.png"])
  expect(r.blocks.map(b => b.kind)).toEqual(["heading", "paragraph"])
  expect(ocrCalls).toHaveLength(1)
  expect(ocrCalls[0].url).toBe("http://127.0.0.1:8102/ocr")
  expect(ocrCalls[0].file).toBeInstanceOf(File)
  expect(ocrCalls[0].file.type).toBe("image/png")
  expect(Buffer.from(await ocrCalls[0].file.arrayBuffer())).toEqual(Buffer.from([137, 80, 78, 71]))
  expect(readdirSync(readingDir(r.id))).toEqual(["1.png"])
  expect((await listAll()).map(x => x.id)).toEqual([r.id])
})

it("import 使用设置中保存的 OCR 地址", async () => {
  process.env.OCR_BASE_URL = "http://127.0.0.1:9999/"
  await createOne()
  expect(ocrCalls[0].url).toBe("http://127.0.0.1:9999/ocr")
})

it("import 多张图片按顺序上传并依次命名", async () => {
  stubOcr(async () => new Response(JSON.stringify(PAGE)))
  const res = await importImages([png("a.png", "image/png"), png("b.jpg", "image/jpeg", [255, 216]), png("c.webp", "image/webp", [82, 73])])
  expect(res.status).toBe(201)
  const j = (await res.json()) as Reading
  expect(j.images).toEqual(["1.png", "2.jpg", "3.webp"])
  expect(ocrCalls.map(c => c.file.type)).toEqual(["image/png", "image/jpeg", "image/webp"])
  expect(readdirSync(readingDir(j.id))).toEqual(["1.png", "2.jpg", "3.webp"])
})

it("chat 返回合法 JSON 时 import 使用 chat 整理结果", async () => {
  chatState.reply = '["The Tar Pit", "Chat paragraph. Two sentences."]'
  const r = await createOne()
  expect(r.title).toBe("The Tar Pit")
  const para = r.blocks[1]
  expect(para.kind === "paragraph" && para.sentences.map(s => s.text)).toEqual(["Chat paragraph.", "Two sentences."])
})

it("import 缺少图片返回 400", async () => {
  const res = await importImages([], "x")
  expect(res.status).toBe(400)
  expect(await res.json()).toEqual({ error: "请至少选择一张图片" })
  expect(await listAll()).toEqual([])
})

it("import 不支持的图片格式与超过 10 张返回 400", async () => {
  const bad = await importImages([png("page.gif", "image/gif")])
  expect(bad.status).toBe(400)
  expect(await bad.json()).toEqual({ error: "仅支持 JPG、PNG、WebP 格式的图片" })
  const many = await importImages(Array.from({ length: 11 }, () => png()))
  expect(many.status).toBe(400)
  expect(await many.json()).toEqual({ error: "最多只能导入 10 张图片" })
})

it("OCR 不可达时返回 500 且错误信息原样到达客户端", async () => {
  stubOcr(async () => {
    throw new TypeError("fetch failed")
  })
  const res = await importImages([png()])
  expect(res.status).toBe(500)
  expect(await res.json()).toEqual({ error: UNREACHABLE })
  expect(await listAll()).toEqual([])
})

it("OCR 返回非 2xx 时同样返回 500 与明确提示", async () => {
  stubOcr(async () => new Response("down", { status: 503 }))
  const res = await importImages([png()])
  expect(res.status).toBe(500)
  expect(await res.json()).toEqual({ error: UNREACHABLE })
})

it("未识别到文字返回 400", async () => {
  stubOcr(async () => new Response(JSON.stringify({ width: 100, height: 100, lines: [{ text: "...", score: 1, box: [0, 0, 9, 9] }] })))
  const res = await importImages([png()])
  expect(res.status).toBe(400)
  expect(await res.json()).toEqual({ error: "没有识别到文字，请换一张更清晰的图片" })
})

it("GET /api/readings/:id 返回文章，不存在时 404", async () => {
  const r = await createOne()
  const ok = await callId("GET", r.id)
  expect(ok.status).toBe(200)
  expect(((await ok.json()) as Reading).id).toBe(r.id)
  const miss = await callId("GET", "nope")
  expect(miss.status).toBe(404)
  expect(await miss.json()).toEqual({ error: "文章不存在" })
})

it("PATCH 更新标题与段落文本并重新切句", async () => {
  const r = await createOne()
  const para = r.blocks[1]
  const res = await callId("PATCH", r.id, { title: "新标题", blocks: [{ id: para.id, kind: "paragraph", text: "First edit. Second edit." }] })
  expect(res.status).toBe(200)
  const j = (await res.json()) as Reading
  expect(j.title).toBe("新标题")
  expect(j.blocks.map(b => [b.id, b.kind])).toEqual([
    [r.blocks[0].id, "heading"],
    [para.id, "paragraph"],
  ])
  expect(j.blocks[1]).toMatchObject({
    kind: "paragraph",
    sentences: [{ text: "First edit." }, { text: "Second edit." }],
  })
  const stored = (await (await callId("GET", r.id)).json()) as Reading
  expect(stored).toEqual(j)
})

it("PATCH 不存在 404，空文本 400，非法请求体 400", async () => {
  expect((await callId("PATCH", "nope", { title: "x" })).status).toBe(404)
  const r = await createOne()
  const empty = await callId("PATCH", r.id, { blocks: [{ id: r.blocks[0].id, kind: "heading", text: " " }] })
  expect(empty.status).toBe(400)
  expect(await empty.json()).toEqual({ error: "文本不能为空" })
  const badTitle = await callId("PATCH", r.id, { title: "" })
  expect(badTitle.status).toBe(400)
  expect(await badTitle.json()).toEqual({ error: "标题不能为空" })
  const badBody = await callId("PATCH", r.id, { blocks: "nope" })
  expect(badBody.status).toBe(400)
  expect(await badBody.json()).toEqual({ error: "blocks 格式错误" })
  const route = await import("@/app/api/readings/[id]/route")
  const broken = new Request("http://localhost/api/readings/x", { method: "PATCH", body: "not json" })
  expect((await route.PATCH(broken as unknown as NextRequest, { params: Promise.resolve({ id: r.id }) })).status).toBe(400)
  expect(((await (await callId("GET", r.id)).json()) as Reading).title).toBe("The Tar Pit")
})

it("DELETE 返回 ok 并删除记录与图片目录", async () => {
  const r = await createOne()
  expect(existsSync(readingDir(r.id))).toBe(true)
  const res = await callId("DELETE", r.id)
  expect(res.status).toBe(200)
  expect(await res.json()).toEqual({ ok: true })
  expect((await callId("GET", r.id)).status).toBe(404)
  expect(existsSync(readingDir(r.id))).toBe(false)
  expect(await listAll()).toEqual([])
  expect((await callId("DELETE", r.id)).status).toBe(404)
})

it("图片路由按扩展名返回正确的 content-type 与字节", async () => {
  const r = await createOne()
  const res = await getImage(r.id, "1.png")
  expect(res.status).toBe(200)
  expect(res.headers.get("Content-Type")).toBe("image/png")
  expect(Buffer.from(await res.arrayBuffer())).toEqual(Buffer.from([137, 80, 78, 71]))

  stubOcr(async () => new Response(JSON.stringify(PAGE)))
  const res2 = await importImages([png("b.jpg", "image/jpeg", [255, 216, 255]), png("c.webp", "image/webp", [82, 73])])
  const j = (await res2.json()) as Reading
  const jpg = await getImage(j.id, "1.jpg")
  expect(jpg.headers.get("Content-Type")).toBe("image/jpeg")
  expect(Buffer.from(await jpg.arrayBuffer())).toEqual(Buffer.from([255, 216, 255]))
  const webp = await getImage(j.id, "2.webp")
  expect(webp.headers.get("Content-Type")).toBe("image/webp")
})

it("图片路由拒绝非法文件名、未登记图片、不存在的文章与缺失文件", async () => {
  const r = await createOne()
  expect((await getImage(r.id, "1.exe")).status).toBe(404)
  expect((await getImage(r.id, "2.png")).status).toBe(404)
  expect((await getImage(r.id, "../../1.png")).status).toBe(404)
  expect((await getImage("nope", "1.png")).status).toBe(404)
  expect((await getImage("../../readings", "1.png")).status).toBe(404)
  unlinkSync(path.join(readingDir(r.id), "1.png"))
  const gone = await getImage(r.id, "1.png")
  expect(gone.status).toBe(404)
  expect(await gone.json()).toEqual({ error: "图片不存在" })
})
