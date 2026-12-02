import { NextRequest, NextResponse } from "next/server"
import { deleteScenario, updateScenarioIcon } from "@/lib/services/scenario"

type Params = { params: Promise<{ id: string }> }

function fail(e: unknown) {
  const message = (e as Error).message
  return NextResponse.json({ error: message }, { status: message === "场景不存在" ? 404 : 400 })
}

export async function PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params
  const { icon } = await req.json()
  try {
    return NextResponse.json(await updateScenarioIcon(id, String(icon ?? "")))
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
