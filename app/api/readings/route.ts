import { NextResponse } from "next/server"
import { listReadings } from "@/lib/services/reading"

export async function GET() {
  return NextResponse.json(await listReadings())
}
