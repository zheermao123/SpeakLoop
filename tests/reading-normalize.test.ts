import { expect, it } from "vitest"
import { DraftBlock, OcrLine, OcrPage, PageRegion, buildBlocks, mergeOcrPages, normalizeHeuristic, splitSentences } from "@/lib/services/reading"

function line(text: string, x0: number, y0: number, x1: number, y1: number): OcrLine {
  return { text, score: 0.99, box: [x0, y0, x1, y1] }
}

function bodyLines(texts: string[], startY = 130, pitch = 30): OcrLine[] {
  return texts.map((t, i) => line(t, 100, startY + i * pitch, 900, startY + i * pitch + 20))
}

function texts(blocks: DraftBlock[]): string[] {
  return blocks.map(b => b.text)
}

it("同一段落按单个空格拼接，行尾连字符断词去连字符直连", () => {
  const lines = [
    line("The team of program-", 100, 100, 900, 120),
    line("mers met on Monday", 100, 130, 900, 150),
    line("to discuss the plan.", 100, 160, 500, 180),
  ]
  expect(normalizeHeuristic(lines)).toEqual([
    { kind: "paragraph", text: "The team of programmers met on Monday to discuss the plan." },
  ])
})

it("连字符前面不是字母时不做断词修复", () => {
  const lines = [line("A long list -", 100, 100, 900, 120), line("item two.", 100, 130, 400, 150)]
  expect(normalizeHeuristic(lines)).toEqual([{ kind: "paragraph", text: "A long list - item two." }])
})

it("下一行缩进超过页宽 1.2% 时开始新段落", () => {
  const lines = [
    line("The first paragraph starts here", 100, 100, 900, 120),
    line("and continues on this line.", 100, 130, 700, 150),
    line("The second paragraph is", 150, 160, 900, 180),
    line("indented like this.", 100, 190, 600, 210),
  ]
  expect(normalizeHeuristic(lines)).toEqual([
    { kind: "paragraph", text: "The first paragraph starts here and continues on this line." },
    { kind: "paragraph", text: "The second paragraph is indented like this." },
  ])
})

it("缩进在阈值内的横向抖动不会拆段", () => {
  const lines = [
    line("The first line of the paragraph.", 100, 100, 900, 120),
    line("The second line drifts a bit.", 106, 130, 900, 150),
    line("The third line drifts back.", 98, 160, 900, 180),
  ]
  expect(texts(normalizeHeuristic(lines))).toEqual([
    "The first line of the paragraph. The second line drifts a bit. The third line drifts back.",
  ])
})

it("行间距超过 0.6 倍行高时开始新段落", () => {
  const lines = [
    line("Paragraph one line one.", 100, 100, 900, 120),
    line("Paragraph one line two.", 100, 130, 900, 150),
    line("Paragraph two line one.", 100, 200, 900, 220),
    line("Paragraph two line two.", 100, 230, 900, 250),
  ]
  expect(normalizeHeuristic(lines)).toEqual([
    { kind: "paragraph", text: "Paragraph one line one. Paragraph one line two." },
    { kind: "paragraph", text: "Paragraph two line one. Paragraph two line two." },
  ])
})

it("移除页顶 8% 区域内的页眉与页码", () => {
  const filler = Array.from({ length: 36 }, (_, i) => `Body text line ${i} goes here.`)
  const blocks = normalizeHeuristic([line("4   The Tar Pit", 100, 40, 400, 60), line("12", 480, 40, 520, 60), ...bodyLines(filler)])
  const joined = texts(blocks).join(" ")
  expect(joined).not.toContain("Tar Pit")
  expect(joined.startsWith("Body text line 0 goes here. Body text line 1 goes here.")).toBe(true)
})

it("页眉区域外的数字开头正文行保留", () => {
  const filler = Array.from({ length: 36 }, (_, i) => `Body text line ${i} goes here.`)
  const blocks = normalizeHeuristic([line("4   The Tar Pit", 100, 40, 400, 60), ...bodyLines(["1995 was a good year for the team.", ...filler])])
  expect(texts(blocks)[0].startsWith("1995 was a good year for the team.")).toBe(true)
})

it("页顶区域的普通文字行保留", () => {
  const filler = Array.from({ length: 36 }, (_, i) => `Body text line ${i} goes here.`)
  const blocks = normalizeHeuristic([line("The Tar Pit", 100, 40, 400, 60), ...bodyLines(filler)])
  expect(texts(blocks).join(" ")).toContain("The Tar Pit")
})

it("传入页区域时每一页的页眉都会被移除", () => {
  const pageLines = (top: number) => [
    line("4   The Tar Pit", 100, top + 40, 400, top + 60),
    ...bodyLines(["First line of page.", "Second line of page."], top + 130),
  ]
  const regions: PageRegion[] = [
    { top: 0, height: 1400, width: 1000 },
    { top: 1440, height: 1400, width: 1000 },
  ]
  expect(normalizeHeuristic([...pageLines(0), ...pageLines(1440)], regions)).toEqual([
    { kind: "paragraph", text: "First line of page. Second line of page." },
    { kind: "paragraph", text: "First line of page. Second line of page." },
  ])
})

it("字号明显更大且较短的行识别为独立标题块", () => {
  const lines = [
    line("The Tar Pit", 320, 100, 680, 150),
    line("Large programming projects", 100, 200, 900, 220),
    line("are rarely late because of", 100, 230, 900, 250),
  ]
  expect(normalizeHeuristic(lines)).toEqual([
    { kind: "heading", text: "The Tar Pit" },
    { kind: "paragraph", text: "Large programming projects are rarely late because of" },
  ])
})

it("标题后的正文即使没有缩进也另起一段", () => {
  const lines = [
    line("Chapter One", 100, 100, 500, 150),
    line("A paragraph directly follows.", 100, 200, 900, 220),
    line("and continues here.", 100, 230, 600, 250),
    line("Chapter Two", 100, 400, 500, 450),
    line("Next paragraph.", 100, 500, 600, 520),
  ]
  expect(normalizeHeuristic(lines)).toEqual([
    { kind: "heading", text: "Chapter One" },
    { kind: "paragraph", text: "A paragraph directly follows. and continues here." },
    { kind: "heading", text: "Chapter Two" },
    { kind: "paragraph", text: "Next paragraph." },
  ])
})

it("宽度达到页宽 60% 的大字号行不视为标题", () => {
  const lines = [
    line("A very long line in large type", 100, 100, 700, 150),
    line("followed by body text.", 100, 200, 600, 220),
  ]
  expect(normalizeHeuristic(lines).map(b => b.kind)).toEqual(["paragraph", "paragraph"])
})

it("移除没有字母的噪声行", () => {
  const lines = [
    line("...", 100, 100, 140, 120),
    line("42", 480, 1300, 520, 1320),
    line("|", 0, 0, 2, 40),
    line("Hello world.", 100, 100, 400, 120),
  ]
  expect(normalizeHeuristic(lines)).toEqual([{ kind: "paragraph", text: "Hello world." }])
})

it("全部是噪声时返回空数组，不产生空文本块", () => {
  expect(normalizeHeuristic([line("...", 0, 0, 10, 10), line("12", 0, 20, 30, 40), line("", 0, 50, 0, 50)])).toEqual([])
  expect(normalizeHeuristic([])).toEqual([])
})

it("清理多余空白与标点前的空格", () => {
  const lines = [line("  Hello ,   world .  ", 100, 100, 400, 120), line("It   works .", 100, 130, 400, 150)]
  expect(texts(normalizeHeuristic(lines))).toEqual(["Hello, world. It works."])
})

it("mergeOcrPages 按累计页高加两倍行高偏移后续页", () => {
  const page = (text: string): OcrPage => ({ width: 1000, height: 1400, lines: [line(text, 100, 100, 900, 120)] })
  const merged = mergeOcrPages([page("a"), page("b"), page("c")])
  expect(merged.map(l => l.text)).toEqual(["a", "b", "c"])
  expect(merged[0].box).toEqual([100, 100, 900, 120])
  expect(merged[1].box).toEqual([100, 100 + 1400 + 40, 900, 120 + 1400 + 40])
  expect(merged[2].box[1]).toBe(100 + 2 * (1400 + 40))
  expect(mergeOcrPages([])).toEqual([])
})

it("splitSentences 按句切分、去掉首尾空白与无字母片段", () => {
  expect(splitSentences("One. Two! Three?\n\n42")).toEqual(["One.", "Two!", "Three?"])
  expect(splitSentences("Hello world")).toEqual(["Hello world"])
  expect(splitSentences("")).toEqual([])
})

it("splitSentences 缩写 Fig. 1.1 不被切开", () => {
  expect(splitSentences("The layout is shown in Fig. 1.1 and explained below. It works.")).toEqual([
    "The layout is shown in Fig. 1.1 and explained below.",
    "It works.",
  ])
  expect(splitSentences("See Fig. 1.1. The next section explains more.")).toEqual([
    "See Fig. 1.1.",
    "The next section explains more.",
  ])
  expect(splitSentences("It is described in Fig. 2. Done.")).toEqual(["It is described in Fig. 2.", "Done."])
})

it("splitSentences 称谓缩写后的大写词不另起一句", () => {
  expect(splitSentences('"Hello," said Mr. Brown. "How are you?"')).toEqual(['"Hello," said Mr. Brown.', '"How are you?"'])
  expect(splitSentences("John F. Kennedy spoke. Then he left.")).toEqual(["John F. Kennedy spoke.", "Then he left."])
})

it("splitSentences 真正的句末短词仍会切分", () => {
  expect(splitSentences("The answer is no. We can't go.")).toEqual(["The answer is no.", "We can't go."])
  expect(splitSentences("No. I will not do it.")).toEqual(["No.", "I will not do it."])
  expect(splitSentences("Go. Stop!")).toEqual(["Go.", "Stop!"])
  expect(splitSentences("Section I. The Beginning")).toEqual(["Section I.", "The Beginning"])
})

it("buildBlocks 标题草稿生成标题块，段落草稿按句切分并生成唯一 id", () => {
  const blocks = buildBlocks([
    { kind: "heading", text: " The Tar Pit " },
    { kind: "paragraph", text: "Brooks wrote it. It is famous." },
    { kind: "paragraph", text: "..." },
  ])
  expect(blocks[0]).toMatchObject({ kind: "heading", text: "The Tar Pit" })
  expect(blocks).toHaveLength(2)
  const para = blocks[1]
  expect(para.kind).toBe("paragraph")
  if (para.kind === "paragraph") expect(para.sentences.map(s => s.text)).toEqual(["Brooks wrote it.", "It is famous."])
  const ids = [blocks[0].id, para.id, ...(para.kind === "paragraph" ? para.sentences.map(s => s.id) : [])]
  expect(new Set(ids).size).toBe(ids.length)
  ids.forEach(id => expect(id).toMatch(/^[0-9a-f-]{36}$/))
})

it("buildBlocks 来自 chat 的草稿按标题特征分类", () => {
  const blocks = buildBlocks(
    [
      { kind: "paragraph", text: "The Tar Pit" },
      { kind: "paragraph", text: "this one starts lowercase" },
      { kind: "paragraph", text: "A short heading that ends with a period." },
      { kind: "paragraph", text: "ALL CAPS TITLE WITHOUT PERIOD" },
      { kind: "paragraph", text: "The next paragraph. It has two sentences." },
      { kind: "paragraph", text: "A" },
      { kind: "paragraph", text: "W".repeat(60) },
    ],
    true
  )
  expect(blocks.map(b => b.kind)).toEqual(["heading", "paragraph", "paragraph", "heading", "paragraph", "heading", "paragraph"])
  expect(blocks[0]).toMatchObject({ text: "The Tar Pit" })
})

it("buildBlocks 启发式草稿不按标题特征二次分类", () => {
  const blocks = buildBlocks([{ kind: "paragraph", text: "The Tar Pit" }])
  expect(blocks[0].kind).toBe("paragraph")
})
