import { mkdtempSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { beforeEach, expect, it } from "vitest"
import { Scenario } from "@/lib/domain/types"
import { read, update } from "@/lib/store/json-store"
import { createScenario, deleteScenario, draftScenario, getScenario, listScenarios, updateScenario, updateScenarioIcon } from "@/lib/services/scenario"
import { isScenarioIconKey } from "@/lib/scenario-icons"
import { FakeChatProvider } from "./fixtures/fake-providers"

beforeEach(() => {
  process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), "sl-test-"))
})

it("listScenarios 首次调用种子 4 个内置场景，幂等", async () => {
  const first = await listScenarios()
  expect(first).toHaveLength(4)
  expect(first.every(s => s.builtin)).toBe(true)
  expect(await listScenarios()).toHaveLength(4)
})

it("内置种子全部带中文角色 personaZh", async () => {
  const list = await listScenarios()
  expect(list.every(s => s.personaZh)).toBe(true)
})

it("内置种子 personaZh 为英文 persona 的忠实翻译", async () => {
  const list = await listScenarios()
  expect(list.find(s => s.id === "builtin-interview")?.personaZh).toBe("你是 Sarah，一家科技公司友好的招聘经理，正在为高级工程师岗位面试学习者。")
  expect(list.find(s => s.id === "builtin-standup")?.personaZh).toBe("你是主持周会的团队负责人。学习者汇报自己的进展、阻塞与计划。")
  expect(list.find(s => s.id === "builtin-oneonone")?.personaZh).toBe("你是 Alex，学习者的经理，正在进行一次轻松的一对一谈话。")
  expect(list.find(s => s.id === "builtin-smalltalk")?.personaZh).toBe("你是 Jamie，来自另一个团队的友好同事，正在办公室咖啡角与学习者闲聊。")
})

it("旧版内置场景（无 personaZh）自动回填并持久化", async () => {
  await update<Scenario>("scenarios", () => [
    { id: "builtin-interview", title: "英文面试", persona: "You are Sarah.", goals: ["a", "b", "c"], difficulty: "medium", builtin: true },
  ])
  const itv = (await listScenarios()).find(s => s.id === "builtin-interview")!
  expect(itv.personaZh).toBe("你是 Sarah，一家科技公司友好的招聘经理，正在为高级工程师岗位面试学习者。")
  const stored = await read<Scenario>("scenarios")
  expect(stored.find(s => s.id === "builtin-interview")?.personaZh).toBe("你是 Sarah，一家科技公司友好的招聘经理，正在为高级工程师岗位面试学习者。")
})

it("内置场景 personaZh 与种子同步（旧文案自动更新）", async () => {
  await update<Scenario>("scenarios", () => [
    { id: "builtin-smalltalk", title: "同事寒暄", persona: "You are Jamie.", personaZh: "旧文案", goals: ["a", "b", "c"], difficulty: "easy", builtin: true },
  ])
  const itv = (await listScenarios()).find(s => s.id === "builtin-smalltalk")!
  expect(itv.personaZh).toBe("你是 Jamie，来自另一个团队的友好同事，正在办公室咖啡角与学习者闲聊。")
})

it("内置场景含英文 persona 与 goals", async () => {
  const list = await listScenarios()
  const itv = list.find(s => s.title.includes("面试"))!
  expect(itv.persona).toMatch(/[a-zA-Z]/)
  expect(itv.goals.length).toBeGreaterThanOrEqual(3)
})

it("createScenario 保存并可查询", async () => {
  const s = await createScenario({ title: "谈判", persona: "You are Chris.", goals: ["a", "b"], difficulty: "hard" })
  expect((await getScenario(s.id))?.title).toBe("谈判")
})

it("createScenario 支持中文角色 personaZh", async () => {
  const s = await createScenario({ title: "谈判", persona: "You are Chris.", personaZh: "AI 扮演 Chris：谈判对手。", goals: ["a", "b"], difficulty: "hard" })
  expect((await getScenario(s.id))?.personaZh).toBe("AI 扮演 Chris：谈判对手。")
})

it("draftScenario 兜底草稿带中文角色", async () => {
  const d = await draftScenario("和外国客户谈判交期", new FakeChatProvider())
  expect(d.id).toBe("")
  expect(d.personaZh).toBe(`情景演练：和外国客户谈判交期`)
})

it("draftScenario 返回未落库草稿（id 为空）", async () => {
  const d = await draftScenario("和外国客户谈判交期", new FakeChatProvider())
  expect(d.id).toBe("")
  expect(d.title).toContain("谈判")
  expect((await listScenarios()).length).toBe(4)
})

it("首次播种返回隔离副本，变异不污染种子", async () => {
  const first = await listScenarios()
  first.reverse()
  first[0].title = "HACKED"
  const { rmSync } = await import("node:fs")
  const { join } = await import("node:path")
  rmSync(join(process.env.DATA_DIR!, "scenarios.json"))
  const again = await listScenarios()
  expect(again).toHaveLength(4)
  expect(again.some(s => s.title === "HACKED")).toBe(false)
  expect(again.map(s => s.id)).toEqual([
    "builtin-interview", "builtin-standup", "builtin-oneonone", "builtin-smalltalk",
  ])
})

it("createScenario 保存合法图标", async () => {
  const s = await createScenario({ title: "谈判", persona: "You are Chris.", goals: ["a"], difficulty: "hard", icon: "handshake" })
  expect((await getScenario(s.id))?.icon).toBe("handshake")
})

it("createScenario 图标非法或缺省时回退为合法图标", async () => {
  const bad = await createScenario({ title: "谈判", persona: "You are Chris.", goals: ["a"], difficulty: "easy", icon: "nope" })
  const none = await createScenario({ title: "培训", persona: "You are Pat.", goals: ["a"], difficulty: "easy" })
  expect(isScenarioIconKey(bad.icon)).toBe(true)
  expect(isScenarioIconKey(none.icon)).toBe(true)
})

it("draftScenario 草稿使用 AI 推荐的合法图标", async () => {
  const chat = {
    async chat() {
      return JSON.stringify({ title: "采购谈判", persona: "You are a supplier.", personaZh: "你是供应商。", goals: ["a"], difficulty: "hard", icon: "cart" })
    },
  }
  const d = await draftScenario("采购谈判", chat as unknown as FakeChatProvider)
  expect(d.icon).toBe("cart")
})

it("draftScenario 草稿图标非法时回退为合法图标", async () => {
  const chat = {
    async chat() {
      return JSON.stringify({ title: "采购谈判", persona: "You are a supplier.", goals: ["a"], difficulty: "hard", icon: "nope" })
    },
  }
  const d = await draftScenario("采购谈判", chat as unknown as FakeChatProvider)
  expect(isScenarioIconKey(d.icon)).toBe(true)
})

it("deleteScenario 删除自定义场景", async () => {
  const s = await createScenario({ title: "谈判", persona: "You are Chris.", goals: ["a"], difficulty: "hard" })
  await deleteScenario(s.id)
  expect(await getScenario(s.id)).toBeUndefined()
  expect((await listScenarios()).length).toBe(4)
})

it("deleteScenario 拒绝删除内置场景", async () => {
  await expect(deleteScenario("builtin-interview")).rejects.toThrow("内置场景不可删除")
  expect(await getScenario("builtin-interview")).toBeDefined()
})

it("deleteScenario 场景不存在时抛错", async () => {
  await expect(deleteScenario("nope")).rejects.toThrow("场景不存在")
})

it("updateScenarioIcon 更新自定义场景图标", async () => {
  const s = await createScenario({ title: "谈判", persona: "You are Chris.", goals: ["a"], difficulty: "hard" })
  const updated = await updateScenarioIcon(s.id, "globe")
  expect(updated.icon).toBe("globe")
  expect((await getScenario(s.id))?.icon).toBe("globe")
})

it("updateScenarioIcon 拒绝内置场景与非法图标", async () => {
  await expect(updateScenarioIcon("builtin-interview", "globe")).rejects.toThrow("内置场景不可修改")
  const s = await createScenario({ title: "谈判", persona: "You are Chris.", goals: ["a"], difficulty: "hard" })
  await expect(updateScenarioIcon(s.id, "nope")).rejects.toThrow("未知图标")
  await expect(updateScenarioIcon("nope", "globe")).rejects.toThrow("场景不存在")
})

it("updateScenario 更新自定义场景全部字段并持久化", async () => {
  const s = await createScenario({ title: "谈判", persona: "You are Chris.", goals: ["a"], difficulty: "hard" })
  const updated = await updateScenario(s.id, {
    title: "价格谈判",
    persona: "You are Pat.",
    personaZh: "你是 Pat。",
    goals: ["a", "b"],
    difficulty: "easy",
    voice: "Serena",
  })
  expect(updated.title).toBe("价格谈判")
  expect(updated.persona).toBe("You are Pat.")
  expect(updated.personaZh).toBe("你是 Pat。")
  expect(updated.goals).toEqual(["a", "b"])
  expect(updated.difficulty).toBe("easy")
  expect(updated.voice).toBe("Serena")
  const stored = await getScenario(s.id)
  expect(stored?.title).toBe("价格谈判")
  expect(stored?.voice).toBe("Serena")
})

it("updateScenario 允许部分字段更新", async () => {
  const s = await createScenario({ title: "谈判", persona: "You are Chris.", goals: ["a"], difficulty: "hard" })
  const updated = await updateScenario(s.id, { title: "only-title" })
  expect(updated.title).toBe("only-title")
  expect(updated.persona).toBe("You are Chris.")
  expect(updated.difficulty).toBe("hard")
  expect(updated.voice).toBeUndefined()
})

it("updateScenario 拒绝内置场景与不存在的场景", async () => {
  await expect(updateScenario("builtin-interview", { title: "x" })).rejects.toThrow("内置场景不可修改")
  await expect(updateScenario("nope", { title: "x" })).rejects.toThrow("场景不存在")
})

it("updateScenario 校验 goals/难度/音色/非空标题与角色", async () => {
  const s = await createScenario({ title: "谈判", persona: "You are Chris.", goals: ["a"], difficulty: "hard" })
  await expect(updateScenario(s.id, { goals: [] })).rejects.toThrow("goals 不能为空")
  await expect(updateScenario(s.id, { goals: ["a", ""] })).rejects.toThrow("goals 不能为空")
  await expect(updateScenario(s.id, { difficulty: "impossible" as Scenario["difficulty"] })).rejects.toThrow("难度不合法")
  await expect(updateScenario(s.id, { voice: "Morgan" })).rejects.toThrow("音色不合法")
  await expect(updateScenario(s.id, { title: "   " })).rejects.toThrow("标题不能为空")
  await expect(updateScenario(s.id, { persona: "" })).rejects.toThrow("角色设定不能为空")
})

it("updateScenario 接受全部合法音色", async () => {
  const s = await createScenario({ title: "谈判", persona: "You are Chris.", goals: ["a"], difficulty: "hard" })
  for (const voice of ["Aiden", "Ryan", "Vivian", "Serena", "Uncle_Fu", "Dylan", "Eric", "Ono_Anna", "Sohee"]) {
    const updated = await updateScenario(s.id, { voice })
    expect(updated.voice).toBe(voice)
  }
})
