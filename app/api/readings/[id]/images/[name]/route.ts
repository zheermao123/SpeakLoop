import { promises as fs } from "node:fs"
import path from "node:path"
import { NextRequest, NextResponse } from "next/server"
import { getReading, readingImageDir } from "@/lib/services/reading"

const TYPES: Record<string, string> = { ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" }

type Params = { params: Promise<{ id: string; name: string }> }

export async function GET(_req: NextRequest, { params }: Params) {
  const { id, name } = await params
  if (!/^\d+\.(jpg|png|webp)$/.test(name)) return NextResponse.json({ error: "图片不存在" }, { status: 404 })
  const reading = await getReading(id)
  if (!reading) return NextResponse.json({ error: "文章不存在" }, { status: 404 })
  if (!reading.images.includes(name)) return NextResponse.json({ error: "图片不存在" }, { status: 404 })
  try {
    const buf = await fs.readFile(path.join(readingImageDir(id), name))
    return new Response(buf, { headers: { "Content-Type": TYPES[path.extname(name)] } })
  } catch {
    return NextResponse.json({ error: "图片不存在" }, { status: 404 })
  }
}
