import ru from "./ru.json"

export type Locale = "en" | "ru"
export const localeKey = "ferrum:locale"

export function locale(): Locale {
  try {
    const saved = localStorage.getItem(localeKey)
    if (saved === "en" || saved === "ru") return saved
  } catch { /* storage unavailable */ }
  return typeof navigator !== "undefined" && /^ru(?:-|$)/i.test(navigator.language) ? "ru" : "en"
}

export function formatLocale(): string {
  if (locale() === "ru") return "ru-RU"
  return typeof navigator !== "undefined" && /^en(?:-|$)/i.test(navigator.language)
    ? navigator.language
    : "en-US"
}

export function setLocale(value: Locale): boolean {
  if (value !== "en" && value !== "ru") return false
  try {
    localStorage.setItem(localeKey, value)
    localStorage.setItem("ferrum:services-language", value)
    return true
  } catch { return false }
}

// Only static UI copy is passed here. Server responses and user data remain
// untouched. No HTML, external dictionaries, or runtime network requests.
export function t(source: string, language: Locale = locale()): string {
  if (language !== "ru") return source
  const key = source.trim()
  const translations: Record<string, string> = ru
  return Object.hasOwn(translations, key) ? source.replace(key, () => translations[key]) : source
}
