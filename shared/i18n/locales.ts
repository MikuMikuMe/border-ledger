/** The order is shared by both pickers and by every bundled catalog row. */
export const localeTags = ["en", "zh-Hans", "zh-Hant", "ja", "fr", "es"] as const
export type Locale = typeof localeTags[number]

export const selfNames = {
  en: "English", "zh-Hans": "简体中文", "zh-Hant": "繁體中文",
  ja: "日本語", fr: "Français", es: "Español",
} as const satisfies Record<Locale, string>

export function isLocale(value: unknown): value is Locale {
  return localeTags.some(tag => tag === value)
}

function supported(tag: string): Locale | undefined {
  try {
    const { language, region, script } = new Intl.Locale(tag)
    if (language !== "zh") return isLocale(language) ? language : undefined
    if (script === "Hans") return "zh-Hans"
    if (script === "Hant") return "zh-Hant"
    if (script) return undefined
    return region === "TW" || region === "HK" || region === "MO" ? "zh-Hant" : "zh-Hans"
  } catch (error) {
    if (error instanceof RangeError) return undefined
    throw error
  }
}

export function matchLocale(preferences: readonly string[]): Locale {
  for (const preference of preferences) {
    const locale = supported(preference)
    if (locale) return locale
  }
  return "en"
}
