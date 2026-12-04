import { NextRequest, NextResponse } from "next/server"
import { ReadingValidationError, createReading } from "@/lib/services/reading"

export async function POST(req: NextRequest) {
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    return NextResponse.json({ error: "请使用 multipart/form-data 上传图片" }, { status: 400 })
  }
  try {
    const files = form.getAll("images").filter((f): f is File => typeof f !== "string")
    const title = form.get("title")
    const reading = await createReading({
      title: typeof title === "string" ? title : undefined,
      images: await Promise.all(
        files.map(async f => ({ name: f.name, data: Buffer.from(await f.arrayBuffer()), mime: f.type }))
      ),
    })
    return NextResponse.json(reading, { status: 201 })
  } catch (e) {
    if (e instanceof ReadingValidationError) return NextResponse.json({ error: e.message }, { status: 400 })
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
