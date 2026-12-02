import {
  Airplane,
  Briefcase,
  CalendarCheck,
  ChartLineUp,
  Chats,
  Coffee,
  Code,
  CurrencyDollar,
  GlobeHemisphereWest,
  GraduationCap,
  Handshake,
  Heart,
  Lightning,
  Megaphone,
  Phone,
  Presentation,
  Scales,
  ShoppingCart,
  Users,
  Wrench,
} from "@phosphor-icons/react"
import { SCENARIO_ICON_KEYS, SCENARIO_ICON_META, ScenarioIconKey } from "@/lib/scenario-icons"

const ICONS: Record<ScenarioIconKey, typeof Briefcase> = {
  briefcase: Briefcase,
  presentation: Presentation,
  users: Users,
  coffee: Coffee,
  chats: Chats,
  handshake: Handshake,
  globe: GlobeHemisphereWest,
  cart: ShoppingCart,
  phone: Phone,
  code: Code,
  chart: ChartLineUp,
  calendar: CalendarCheck,
  wrench: Wrench,
  graduation: GraduationCap,
  travel: Airplane,
  lightning: Lightning,
  megaphone: Megaphone,
  heart: Heart,
  contract: Scales,
  finance: CurrencyDollar,
}

export function ScenarioTile({
  iconKey,
  size = 40,
  solid = false,
}: {
  iconKey: ScenarioIconKey
  size?: number
  solid?: boolean
}) {
  const meta = SCENARIO_ICON_META[iconKey]
  const Icon = ICONS[iconKey]
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * (solid ? 0.28 : 0.3)),
        display: "grid",
        placeItems: "center",
        background: solid ? meta.color : `${meta.color}1F`,
        color: solid ? "#ffffff" : meta.color,
        flexShrink: 0,
      }}
    >
      <Icon size={Math.round(size / 2)} weight="fill" />
    </span>
  )
}

export function ScenarioIconPicker({
  value,
  onChange,
}: {
  value: ScenarioIconKey
  onChange: (key: ScenarioIconKey) => void
}) {
  return (
    <div role="radiogroup" aria-label="场景图标" className="icon-picker">
      {SCENARIO_ICON_KEYS.map(key => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={key === value}
          aria-label={SCENARIO_ICON_META[key].label}
          title={SCENARIO_ICON_META[key].label}
          className={"icon-picker-btn" + (key === value ? " selected" : "")}
          onClick={() => onChange(key)}
        >
          <ScenarioTile iconKey={key} size={36} />
        </button>
      ))}
    </div>
  )
}
