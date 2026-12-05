import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { deleteScenario, updateScenario, updateScenarioIcon } from "@/lib/services/scenario"

type Params = { params: Promise<{ id: string }> }

const PatchSchema = z.object({
  icon: z.string().optional(),
  title: z.string().optional(),
  persona: z.string().optional(),
  personaZh: z.string().optional(),
  goals: z.array(z.string()).optional(),
  difficulty: z.enum(["easy", "medium", "hard"]).optional(),
  voice: z.string().optional(),
})

function fail(e: unknown) {
  const message = (e as Error).message
  return NextResponse.json({ error: message }, { status: message === "场景不存在" ? 404 : 400 })
}

export async function PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params
  const parsed = PatchSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "请求参数不合法" }, { status: 400 })
  const { icon, ...patch } = parsed.data
  try {
    let result
    if (icon !== undefined) result = await updateScenarioIcon(id, icon)
    if (Object.keys(patch).length) result = await updateScenario(id, patch)
    if (!result) throw new Error("缺少要更新的字段")
    return NextResponse.json(result)
  } catch (e) {
    return fail(e)
  }
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  const { id } = await params
  try {
    await deleteScenario(id)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return fail(e)
  }
}
