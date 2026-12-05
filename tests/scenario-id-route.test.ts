import { mkdtempSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { beforeEach, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

vi.mock("@/lib/providers/types", async () => {
  const { FakeChatProvider } = await import("./fixtures/fake-providers")
  return { getChat: async () => new FakeChatProvider() }
})

beforeEach(() => {
  process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), "sl-test-"))
})

async function createCustom() {
  const { POST } = await import("@/app/api/scenarios/route")
  const req = new Request("http://localhost/api/scenarios", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title: "采购谈判", persona: "You are a supplier.", goals: ["a"], difficulty: "hard", icon: "cart" }),
  })
  const res = await POST(req as unknown as NextRequest)
  return (await res.json()) as { id: string; icon?: string }
}

async function call(method: "PATCH" | "DELETE", id: string, body?: unknown) {
  const route = await import("@/app/api/scenarios/[id]/route")
  const req = new Request(`http://localhost/api/scenarios/${id}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  })
  const handler = method === "PATCH" ? route.PATCH : route.DELETE
  return handler(req as unknown as NextRequest, { params: Promise.resolve({ id }) })
}

it("POST 接受并保存合法图标", async () => {
  const s = await createCustom()
  expect(s.icon).toBe("cart")
})

it("DELETE 删除自定义场景返回 200", async () => {
  const s = await createCustom()
  const res = await call("DELETE", s.id)
  expect(res.status).toBe(200)
  const { GET } = await import("@/app/api/scenarios/route")
  const list = (await (await GET()).json()) as { id: string }[]
  expect(list.some(x => x.id === s.id)).toBe(false)
})

it("DELETE 内置场景返回 400，不存在的场景返回 404", async () => {
  expect((await call("DELETE", "builtin-interview")).status).toBe(400)
  expect((await call("DELETE", "nope")).status).toBe(404)
})

it("PATCH 更新自定义场景图标", async () => {
  const s = await createCustom()
  const res = await call("PATCH", s.id, { icon: "globe" })
  expect(res.status).toBe(200)
  expect(((await res.json()) as { icon?: string }).icon).toBe("globe")
})

it("PATCH 拒绝内置场景与非法图标", async () => {
  expect((await call("PATCH", "builtin-interview", { icon: "globe" })).status).toBe(400)
  const s = await createCustom()
  expect((await call("PATCH", s.id, { icon: "nope" })).status).toBe(400)
})

it("PATCH 更新自定义场景字段并返回最新场景", async () => {
  const s = await createCustom()
  const res = await call("PATCH", s.id, { title: "价格谈判", goals: ["g1", "g2"], difficulty: "easy", voice: "Serena" })
  expect(res.status).toBe(200)
  const j = await res.json()
  expect(j.title).toBe("价格谈判")
  expect(j.goals).toEqual(["g1", "g2"])
  expect(j.difficulty).toBe("easy")
  expect(j.voice).toBe("Serena")
})

it("PATCH 可同时更新图标与字段", async () => {
  const s = await createCustom()
  const j = await (await call("PATCH", s.id, { icon: "globe", title: "新标题" })).json()
  expect(j.icon).toBe("globe")
  expect(j.title).toBe("新标题")
})

it("PATCH 非法字段返回 400", async () => {
  const s = await createCustom()
  expect((await call("PATCH", s.id, { goals: [] })).status).toBe(400)
  expect((await call("PATCH", s.id, { voice: "Morgan" })).status).toBe(400)
  expect((await call("PATCH", s.id, { difficulty: "harder" })).status).toBe(400)
  expect((await call("PATCH", s.id, {})).status).toBe(400)
  expect((await call("PATCH", s.id, { difficulty: 3 })).status).toBe(400)
})

it("PATCH 内置场景改字段返回 400，不存在返回 404", async () => {
  expect((await call("PATCH", "builtin-interview", { title: "x" })).status).toBe(400)
  expect((await call("PATCH", "nope", { title: "x" })).status).toBe(404)
})
