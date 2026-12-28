import { locale, setLocale, t, type Locale } from "@/lib/i18n"

export function LanguageSwitch() {
  return (
    <select
      aria-label={t("Language")}
      title={t("Language")}
      value={locale()}
      onChange={(event) => {
        if (setLocale(event.target.value as Locale)) window.location.reload()
      }}
      className="h-9 max-w-24 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text)]"
    >
      <option value="en" lang="en">EN</option>
      <option value="ru" lang="ru">RU</option>
    </select>
  )
}
