import { mkdtempSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { beforeEach, expect, it } from "vitest"
import { NextRequest } from "next/server"

beforeEach(() => {
  process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), "sl-test-"))
  delete process.env.OCR_BASE_URL
  delete process.env.OCR_PROVIDER
})

async function get() {
  const { GET } = await import("@/app/api/settings/route")
  return GET()
}

async function put(body: unknown) {
  const { PUT } = await import("@/app/api/settings/route")
  const req = new Request("http://localhost/api/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  return PUT(req as unknown as NextRequest)
}

it("GET 脱敏配置包含 ocr 默认段", async () => {
  const j = await (await get()).json()
  expect(j.ocr).toEqual({ provider: "rapidocr-local", baseUrl: "http://127.0.0.1:8102" })
})

it("PUT 保存 ocr.baseUrl 并回显，随后 GET 仍为新值", async () => {
  const r = await put({ ocr: { baseUrl: "http://127.0.0.1:9000" } })
  expect(r.status).toBe(200)
  expect((await r.json()).ocr).toEqual({ provider: "rapidocr-local", baseUrl: "http://127.0.0.1:9000" })
  expect((await (await get()).json()).ocr.baseUrl).toBe("http://127.0.0.1:9000")
})

it("PUT 只改 ocr 不影响 stt/tts", async () => {
  await put({ stt: { baseUrl: "http://127.0.0.1:7000" } })
  await put({ ocr: { baseUrl: "http://127.0.0.1:9000" } })
  const j = await (await get()).json()
  expect(j.stt.baseUrl).toBe("http://127.0.0.1:7000")
  expect(j.tts.baseUrl).toBe("http://127.0.0.1:8101")
})

it("PUT ocr.baseUrl 非 http(s) 返回 400", async () => {
  const r = await put({ ocr: { baseUrl: "ftp://127.0.0.1" } })
  expect(r.status).toBe(400)
  expect((await r.json()).error).toContain("http://")
  expect((await (await get()).json()).ocr.baseUrl).toBe("http://127.0.0.1:8102")
})

it("PUT ocr.provider 不支持时返回 400", async () => {
  const r = await put({ ocr: { provider: "tesseract" } })
  expect(r.status).toBe(400)
  expect((await r.json()).error).toBe("ocr.provider 仅支持 rapidocr-local")
})
