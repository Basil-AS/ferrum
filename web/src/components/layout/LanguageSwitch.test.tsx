import { render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { LanguageSwitch } from "./LanguageSwitch"
import { setLocale } from "@/lib/i18n"

afterEach(() => localStorage.clear())

describe("LanguageSwitch", () => {
  it("presents the Russian interface preference with an accessible label", () => {
    setLocale("ru")
    render(<LanguageSwitch />)
    expect(screen.getByRole("combobox", { name: "Язык" })).toHaveValue("ru")
    expect(screen.getByRole("option", { name: "EN" })).toBeInTheDocument()
    expect(screen.getByRole("option", { name: "RU" })).toBeInTheDocument()
  })
})
