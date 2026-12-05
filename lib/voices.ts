export const TTS_VOICES = ["Aiden", "Ryan", "Vivian", "Serena", "Uncle_Fu", "Dylan", "Eric", "Ono_Anna", "Sohee"] as const

export type TTSVoice = (typeof TTS_VOICES)[number]
