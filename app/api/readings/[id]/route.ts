import { NextRequest, NextResponse } from "next/server"
import { ReadingPatchBlock, ReadingValidationError, deleteReading, getReading, updateReading } from "@/lib/services/reading"

type Params = { params: Promise<{ id: string }> }

function fail(e: unknown) {
  const message = (e as Error).message
  const status = message === "文章不存在" ? 404 : e instanceof ReadingValidationError ? 400 : 500
  return NextResponse.json({ error: message }, { status })
}

export async function GET(_req: NextRequest, { params }: Params) {
  const { id } = await params
  const reading = await getReading(id)
  if (!reading) return NextResponse.json({ error: "文章不存在" }, { status: 404 })
  return NextResponse.json(reading)
}

export async function PATCH(req: NextRequest, { params }: Params) {
  const { id } = await params
  const body = (await req.json().catch(() => null)) as { title?: unknown; blocks?: unknown } | null
  if (!body || typeof body !== "object") return NextResponse.json({ error: "请求体格式错误" }, { status: 400 })
  const title = typeof body.title === "string" ? body.title : undefined
  if (body.blocks !== undefined && !Array.isArray(body.blocks)) {
    return NextResponse.json({ error: "blocks 格式错误" }, { status: 400 })
  }
  const blocks = Array.isArray(body.blocks) ? (body.blocks as ReadingPatchBlock[]) : undefined
  try {
    return NextResponse.json(await updateReading(id, { title, blocks }))
  } catch (e) {
    return fail(e)
  }
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  const { id } = await params
  try {
    await deleteReading(id)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return fail(e)
  }
}
