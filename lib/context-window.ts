export function trimContext<T extends { role: string; content: string }>(
  messages: T[],
  opts?: { keepFirst?: number; recent?: number }
): T[] {
  const keepFirst = opts?.keepFirst ?? 2
  const recent = opts?.recent ?? 18
  if (messages.length <= keepFirst + recent) return messages
  const head = messages.slice(0, keepFirst)
  const tail = recent > 0 ? messages.slice(-recent) : []
  const out = [...head, ...tail]
  return out.length > 0 ? out : messages
}
