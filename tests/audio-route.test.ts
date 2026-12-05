import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, it } from "vitest"

let dir: string

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "sl-audio-"))
  process.env.DATA_DIR = dir
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

async function call(parts: string[]) {
  const { GET } = await import("@/app/api/audio/[...path]/route")
  return GET(new Request("http://localhost/api/audio/" + parts.join("/")), {
    params: Promise.resolve({ path: parts }),
  })
}

it("穿越路径返回 403", async () => {
  writeFileSync(path.join(dir, "secret.wav"), Buffer.from("TOPSECRET"))
  const res = await call(["..", "secret.wav"])
  expect(res.status).toBe(403)
  expect(await res.text()).toBe("forbidden")
})

it("多重穿越与同边界路径返回 403", async () => {
  expect((await call(["..", "..", "x.wav"])).status).toBe(403)
  expect((await call([".."])).status).toBe(403)
})

it("取消式子路径不逃逸，按普通路径处理", async () => {
  expect((await call(["sub", "..", "secret.wav"])).status).toBe(404)
})

it("正常文件返回 200 与内容", async () => {
  mkdirSync(path.join(dir, "audio"), { recursive: true })
  writeFileSync(path.join(dir, "audio", "t1.wav"), Buffer.from("WAVDATA"))
  const res = await call(["t1.wav"])
  expect(res.status).toBe(200)
  expect(res.headers.get("Content-Type")).toBe("audio/wav")
  expect(await res.text()).toBe("WAVDATA")
})

it("嵌套会话路径可读，未知文件返回 404", async () => {
  mkdirSync(path.join(dir, "audio", "sess1"), { recursive: true })
  writeFileSync(path.join(dir, "audio", "sess1", "t1.webm"), Buffer.from("WEBMDATA"))
  const ok = await call(["sess1", "t1.webm"])
  expect(ok.status).toBe(200)
  expect(await ok.text()).toBe("WEBMDATA")
  expect((await call(["sess1", "nope.webm"])).status).toBe(404)
})
