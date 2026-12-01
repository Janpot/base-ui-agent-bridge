// Adapted from UI SDK foundation/text/match.ts and page/agent/agent.ts at b5468c6.
const diacritics = /\p{Diacritic}/gu
const latin = /\p{Script=Latin}/u
const letters = [..."abcdefghijklmnopqrstuvwxyz"]
let collator: Intl.Collator | undefined
let locale: string | undefined
const characters = new Map<string, string>()

export function fold(text: string) {
  const language = globalThis.navigator?.language
  if (!collator || language !== locale) {
    locale = language
    collator = new Intl.Collator(locale, { sensitivity: "base", usage: "search" })
    characters.clear()
  }
  const lower = /^(tr|az|lt)\b/i.test(locale ?? "")
    ? (value: string) => value.toLocaleLowerCase(locale)
    : (value: string) => value.toLowerCase()
  if (/^[\x00-\x7f]*$/.test(text)) return lower(text)
  let result = ""
  for (const char of text) {
    let folded = characters.get(char)
    if (folded === undefined) {
      const lowered = lower(char)
      const stripped = lower(char.normalize("NFD").replace(diacritics, ""))
      folded = stripped.length === char.length && stripped !== lowered && collator.compare(char, stripped) === 0
        ? stripped
        : latin.test(char) ? letters.find(letter => collator!.compare(char, letter) === 0) : undefined
      folded ??= lowered.length === char.length ? lowered : char
      characters.set(char, folded)
    }
    result += folded
  }
  return result
}

export const compact = (text: string) => text.replace(/\s+/g, " ").trim()
export const wordsOf = (text: string) => ` ${fold(text).replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim()} `
export const wordsMatch = (text: string, query: string) => !!wordsOf(query).trim() && wordsOf(text).includes(wordsOf(query))
export const brief = (text: string) => text.length > 80 ? `${text.slice(0, 80)}…` : text
export const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export function quoted(value: unknown) {
  let text: string
  try {
    text = JSON.stringify(value) ?? "nothing"
  } catch {
    text = String(value)
  }
  return text.length > 60 ? `${text.slice(0, 60)}…` : text
}
