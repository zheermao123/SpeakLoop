import { expect, it, vi } from "vitest"
import { ChatProvider } from "@/lib/providers/types"
import { OcrLine, normalizeWithChat, runOcr } from "@/lib/services/reading"

const UNREACHABLE = "文字识别服务未启动，请在设置中检查 OCR 地址"

const LINES: OcrLine[] = [
  { text: "The Tar Pit", score: 1, box: [100, 100, 400, 120] },
  { text: "First paragraph.", score: 1, box: [100, 130, 500, 150] },
  { text: "Second sentence.", score: 1, box: [100, 160, 500, 180] },
]

function fakeChat(reply: string | Error, calls: string[] = []): ChatProvider {
  return {
    async chat(system, messages) {
      calls.push(`${system}\n${messages[messages.length - 1].content}`)
      if (reply instanceof Error) throw reply
      return reply
    },
    async chatStream() {
      return ""
    },
  }
}

it("runOcr 以 multipart 字段 file 上传并返回识别页面", async () => {
  let captured: { url: string; method?: string; form: FormData } | null = null
  const page = await runOcr(Buffer.from("img-bytes"), "image/png", "http://127.0.0.1:8102/", async (url, init) => {
    captured = { url: String(url), method: init?.method, form: init?.body as FormData }
    return new Response(JSON.stringify({ width: 800, height: 1200, lines: [{ text: "Hi", score: 0.9, box: [1, 2, 3, 4] }] }))
  })
  expect(captured!.url).toBe("http://127.0.0.1:8102/ocr")
  expect(captured!.method).toBe("POST")
  const file = captured!.form.get("file") as File
  expect(file).toBeInstanceOf(File)
  expect(file.name).toBe("page.png")
  expect(file.type).toBe("image/png")
  expect(Buffer.from(await file.arrayBuffer()).toString()).toBe("img-bytes")
  expect(page).toEqual({ width: 800, height: 1200, lines: [{ text: "Hi", score: 0.9, box: [1, 2, 3, 4] }] })
})

it("runOcr 服务不可达、非 2xx 或响应异常时抛出明确错误", async () => {
  const jpeg = Buffer.from("x")
  await expect(
    runOcr(jpeg, "image/jpeg", "http://127.0.0.1:9", async () => {
      throw new TypeError("fetch failed")
    })
  ).rejects.toThrow(UNREACHABLE)
  await expect(runOcr(jpeg, "image/jpeg", "http://127.0.0.1:9", async () => new Response("down", { status: 503 }))).rejects.toThrow(UNREACHABLE)
  await expect(runOcr(jpeg, "image/jpeg", "http://127.0.0.1:9", async () => new Response("<html>", { status: 200 }))).rejects.toThrow(UNREACHABLE)
  await expect(
    runOcr(jpeg, "image/jpeg", "http://127.0.0.1:9", async () => new Response(JSON.stringify({ width: 1, height: 1 })))
  ).rejects.toThrow(UNREACHABLE)
})

it("normalizeWithChat 发送行文本 JSON 数组并返回段落草稿", async () => {
  const calls: string[] = []
  const drafts = await normalizeWithChat(LINES, fakeChat('["The Tar Pit", "First paragraph. Second sentence."]', calls))
  expect(drafts).toEqual([
    { kind: "paragraph", text: "The Tar Pit" },
    { kind: "paragraph", text: "First paragraph. Second sentence." },
  ])
  expect(calls).toHaveLength(1)
  const [system, user] = calls[0].split("\n")
  expect(system).toContain("JSON array")
  expect(JSON.parse(user)).toEqual(["The Tar Pit", "First paragraph.", "Second sentence."])
})

it("normalizeWithChat 容忍 markdown 围栏与前后空白", async () => {
  const drafts = await normalizeWithChat(LINES, fakeChat('```json\n["The Tar Pit", "First paragraph. Second sentence."]\n```'))
  expect(drafts.map(d => d.text)).toEqual(["The Tar Pit", "First paragraph. Second sentence."])
})

it("normalizeWithChat 非法 JSON 抛错", async () => {
  await expect(normalizeWithChat(LINES, fakeChat("Sorry, I cannot help with that."))).rejects.toThrow()
  await expect(normalizeWithChat(LINES, fakeChat("The Tar Pit"))).rejects.toThrow()
  await expect(normalizeWithChat(LINES, fakeChat(""))).rejects.toThrow()
})

it("normalizeWithChat 形状不对时抛错", async () => {
  await expect(normalizeWithChat(LINES, fakeChat('{"paragraphs": ["The Tar Pit", "First paragraph. Second sentence."]}'))).resolves.toHaveLength(2)
  await expect(normalizeWithChat(LINES, fakeChat('["The Tar Pit", 42]'))).rejects.toThrow("格式错误")
  await expect(normalizeWithChat(LINES, fakeChat('["The Tar Pit", "   "]'))).rejects.toThrow("格式错误")
  await expect(normalizeWithChat(LINES, fakeChat('{"a":1}'))).rejects.toThrow("格式错误")
  await expect(normalizeWithChat(LINES, fakeChat("[]"))).rejects.toThrow("长度")
})

it("normalizeWithChat 输出长度超出输入的 50%–200% 时抛错", async () => {
  const tooShort = fakeChat(JSON.stringify(["Short."]))
  await expect(normalizeWithChat(LINES, tooShort)).rejects.toThrow("长度")
  await expect(
    normalizeWithChat(LINES, fakeChat(JSON.stringify([`First paragraph. Second sentence. ${"Padding text. ".repeat(30)}`])))
  ).rejects.toThrow("长度")
})

it("normalizeWithChat 无有效文本行时不调用模型", async () => {
  const chat = vi.fn(async () => '["x"]')
  const drafts = await normalizeWithChat([{ text: "42", score: 1, box: [0, 0, 1, 1] }], chat as unknown as ChatProvider)
  expect(drafts).toEqual([])
  expect(chat).not.toHaveBeenCalled()
})
