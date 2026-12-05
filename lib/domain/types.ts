export interface Scenario {
  id: string
  title: string
  persona: string
  personaZh?: string
  goals: string[]
  difficulty: "easy" | "medium" | "hard"
  builtin: boolean
  voice?: string
  icon?: string
}

export interface Turn {
  id: string
  userText: string
  aiText: string
  audioUrl?: string
  duration?: number
  sttProvider: string
  confidence?: number
  createdAt: string
}

export interface ReportCorrection {
  turnId: string
  original: string
  type: "grammar" | "vocab" | "idiom"
  improved: string
  explanation: string
}

export interface Report {
  sessionId: string
  summary: string
  highlights: string[]
  corrections: ReportCorrection[]
  vocabCandidates: { word: string; translation: string; example: string }[]
}

export interface Session {
  id: string
  scenarioId: string
  startedAt: string
  endedAt?: string
  turns: Turn[]
  goalProgress?: number[]
  report?: Report
}

export type VocabStatus = "new" | "learning" | "mastered" | "ignored"

export interface VocabWord {
  id: string
  word: string
  translation: string
  example: string
  sourceSessionId: string
  status: VocabStatus
  timesEncountered: number
  timesHeard?: number
  nextReviewAt?: string
  lastUsedAt?: string
  createdAt: string
}

export interface Reading {
  id: string
  title: string
  lang: "en"
  createdAt: string
  images: string[]
  blocks: ReadingBlock[]
}

export type ReadingBlock =
  | { id: string; kind: "heading"; text: string }
  | { id: string; kind: "paragraph"; sentences: { id: string; text: string }[] }
