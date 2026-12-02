import { expect, it } from "vitest"
import {
  SCENARIO_ICON_KEYS,
  isScenarioIconKey,
  scenarioIconKey,
  scenarioIconKeyForText,
} from "@/lib/scenario-icons"

it("内置场景图标固定（§9 裁定的四个磁贴）", () => {
  expect(scenarioIconKey({ id: "builtin-interview", builtin: true })).toBe("briefcase")
  expect(scenarioIconKey({ id: "builtin-standup", builtin: true })).toBe("presentation")
  expect(scenarioIconKey({ id: "builtin-oneonone", builtin: true })).toBe("users")
  expect(scenarioIconKey({ id: "builtin-smalltalk", builtin: true })).toBe("coffee")
})

it("自定义场景带合法 icon 时使用该图标", () => {
  expect(scenarioIconKey({ id: "x", builtin: false, icon: "handshake" })).toBe("handshake")
})

it("自定义场景无 icon 时得到稳定且合法的图标", () => {
  const key = scenarioIconKey({ id: "custom-abc", builtin: false })
  expect(SCENARIO_ICON_KEYS).toContain(key)
  expect(scenarioIconKey({ id: "custom-abc", builtin: false })).toBe(key)
})

it("自定义场景 icon 非法时回退为稳定图标", () => {
  const key = scenarioIconKey({ id: "custom-abc", builtin: false, icon: "nope" })
  expect(key).toBe(scenarioIconKey({ id: "custom-abc", builtin: false }))
  expect(isScenarioIconKey(key)).toBe(true)
})

it("scenarioIconKeyForText 确定性且始终返回合法 key", () => {
  expect(scenarioIconKeyForText("采购谈判")).toBe(scenarioIconKeyForText("采购谈判"))
  expect(SCENARIO_ICON_KEYS).toContain(scenarioIconKeyForText(""))
})

it("isScenarioIconKey 只接受注册表内的自有键", () => {
  expect(isScenarioIconKey("globe")).toBe(true)
  expect(isScenarioIconKey("nope")).toBe(false)
  expect(isScenarioIconKey("constructor")).toBe(false)
  expect(isScenarioIconKey("toString")).toBe(false)
  expect(isScenarioIconKey(undefined)).toBe(false)
})
