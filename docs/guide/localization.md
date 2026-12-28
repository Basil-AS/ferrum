# Interface language

Ferrum supports an English and Russian interface preference. Choose EN or RU in the header, or on the sign-in/setup screen. The preference is stored in the current browser; the application reloads to apply the same language to navigation and static menus. If no preference is saved, a Russian browser locale selects Russian; other locales fall back to English.

The Russian dictionary is bundled with the application. It translates navigation, core page labels, forms, table column headings, date presets, accessibility labels, notifications, many confirmation dialogs and dashboard widgets. The existing service catalog preference is synchronized when the application language changes. No external translation service, provider, network access or new permission is needed.

## Contributing

- Import `t` from `@/lib/i18n` and wrap static user-facing text. The English source remains the fallback; add the corresponding key to `web/src/lib/i18n/ru.json`.
- Do not translate API enum values, permission identifiers, configuration keys, names supplied by users, shell commands, URLs, logs or server responses.
- Date controls, timestamps and common relative-time and uptime formatting follow the chosen locale. New dynamic messages and grammatical plurals require additional locale-aware handling. Some dynamic notifications, server-provided errors, technical terms and third-party controls still appear in English. The translation is intentionally not represented as exhaustive.
- Do not insert HTML into translations. They are rendered as text, and dictionary lookup accepts own properties only.
- Run the frontend tests and production build. Check both locales when adding or changing screens, particularly destructive confirmations.
