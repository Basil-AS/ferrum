import { afterEach, describe, expect, it } from "vitest"
import { formatLocale, locale, localeKey, setLocale, t } from "./index"

afterEach(() => localStorage.clear())

describe("interface language", () => {
  it("keeps the default English copy and translates known Russian keys", () => {
    expect(t("Overview", "en")).toBe("Overview")
    expect(t("Overview", "ru")).toBe("Обзор")
    expect(t("  Overview ", "ru")).toBe("  Обзор ")
  })
  it("leaves unknown and prototype-like keys untouched", () => {
    for (const key of ["__proto__", "constructor", "toString", "<script>alert(1)</script>"]) {
      expect(t(key, "ru")).toBe(key)
    }
  })
  it("persists a valid preference and synchronizes the service catalog", () => {
    expect(setLocale("ru")).toBe(true)
    expect(locale()).toBe("ru")
    expect(formatLocale()).toBe("ru-RU")
    expect(localStorage.getItem("ferrum:services-language")).toBe("ru")
    expect(setLocale("en")).toBe(true)
    expect(locale()).toBe("en")
    expect(localStorage.getItem(localeKey)).toBe("en")
  })
})
