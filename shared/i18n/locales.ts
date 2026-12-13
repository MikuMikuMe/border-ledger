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

// Some Android JS engines expose Intl formatting without the Locale constructor.
function localeParts(tag: string) {
  if (typeof Intl.Locale === "function") return new Intl.Locale(tag)
  const canonical = Intl.getCanonicalLocales?.(tag)[0] ?? tag
  const [language, first = "", second = ""] = canonical.split("-")
  const script = /^[a-z]{4}$/i.test(first) ? first.toLowerCase() : ""
  return {
    language: language.toLowerCase(),
    script: script && script[0].toUpperCase() + script.slice(1),
    region: (script ? second : first).toUpperCase(),
  }
}

function chineseLocale(script?: string, region?: string): Locale | undefined {
  if (script === "Hans") return "zh-Hans"
  if (script === "Hant") return "zh-Hant"
  if (script) return undefined
  return ["TW", "HK", "MO"].includes(region ?? "") ? "zh-Hant" : "zh-Hans"
}

function supported(tag: string): Locale | undefined {
  try {
    const { language, region, script } = localeParts(tag)
    if (language === "zh") return chineseLocale(script, region)
    return isLocale(language) ? language : undefined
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
