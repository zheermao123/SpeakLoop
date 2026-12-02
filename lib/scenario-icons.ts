import { Scenario } from "@/lib/domain/types"

export const SCENARIO_ICON_META = {
  briefcase: { label: "工作", color: "#5B5BD6" },
  presentation: { label: "汇报", color: "#FFB300" },
  users: { label: "沟通", color: "#34C759" },
  coffee: { label: "寒暄", color: "#FF7847" },
  chats: { label: "讨论", color: "#007AFF" },
  handshake: { label: "谈判", color: "#30B0C7" },
  globe: { label: "国际", color: "#AF52DE" },
  cart: { label: "销售", color: "#FF9500" },
  phone: { label: "电话", color: "#5856D6" },
  code: { label: "技术", color: "#0A84FF" },
  chart: { label: "数据", color: "#32ADE6" },
  calendar: { label: "会议", color: "#FF6482" },
  wrench: { label: "问题处理", color: "#8E8E93" },
  graduation: { label: "培训", color: "#5AC8FA" },
  travel: { label: "出差", color: "#FF9F0A" },
  lightning: { label: "紧急", color: "#FFD60A" },
  megaphone: { label: "推广", color: "#FF375F" },
  heart: { label: "客户关怀", color: "#FF2D55" },
  contract: { label: "合同", color: "#BF5AF2" },
  finance: { label: "预算", color: "#30D158" },
} as const

export type ScenarioIconKey = keyof typeof SCENARIO_ICON_META

export const SCENARIO_ICON_KEYS = Object.keys(SCENARIO_ICON_META) as ScenarioIconKey[]

const BUILTIN_ICON: Record<string, ScenarioIconKey> = {
  "builtin-interview": "briefcase",
  "builtin-standup": "presentation",
  "builtin-oneonone": "users",
  "builtin-smalltalk": "coffee",
}

export function isScenarioIconKey(value: unknown): value is ScenarioIconKey {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(SCENARIO_ICON_META, value)
}

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  return h >>> 0
}

export function scenarioIconKeyForText(text: string): ScenarioIconKey {
  return SCENARIO_ICON_KEYS[hash(text) % SCENARIO_ICON_KEYS.length]
}

export function scenarioIconKey(scenario: Pick<Scenario, "id" | "builtin" | "icon">): ScenarioIconKey {
  if (scenario.builtin) return BUILTIN_ICON[scenario.id] ?? "chats"
  if (isScenarioIconKey(scenario.icon)) return scenario.icon
  return scenarioIconKeyForText(scenario.id)
}
