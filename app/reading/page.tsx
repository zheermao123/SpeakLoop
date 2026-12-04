"use client"

import { useEffect, useState } from "react"
import ReadingList from "@/components/ReadingList"
import ReadingReader from "@/components/ReadingReader"
import { Reading } from "@/lib/domain/types"

export default function ReadingPage() {
  const [readings, setReadings] = useState<Reading[] | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)

  const load = () =>
    fetch("/api/readings")
      .then(r => r.json())
      .then((list: Reading[]) => setReadings(Array.isArray(list) ? list : []))
      .catch(() => setReadings([]))

  useEffect(() => {
    load()
    fetch("/api/tts/warmup", { method: "POST" }).catch(() => {})
  }, [])

  const back = () => {
    setOpenId(null)
    load()
  }

  if (openId) return <ReadingReader id={openId} onBack={back} onChanged={load} />
  return <ReadingList readings={readings ?? []} loading={readings === null} onRefresh={load} onOpen={setOpenId} />
}
