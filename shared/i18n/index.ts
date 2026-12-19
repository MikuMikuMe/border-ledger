import web from "./web"
import mobile from "./mobile"
import native from "./native"
import { languageRows } from "./language"
import { localeTags, type Locale } from "./locales"

export * from "./locales"
export type CatalogRow = readonly [string, string, string, string, string, string]
export const catalogRows = { ...web, ...mobile, ...native, ...languageRows } as const satisfies Record<string, CatalogRow>
export type MessageKey = keyof typeof catalogRows
type Slot<K extends string> = K extends `${string}{${infer Name}}${infer Rest}` ? Name | Slot<Rest> : never
type Values = Readonly<Record<string, string | number>>
type Arguments<K extends string> = [Slot<K>] extends [never] ? [] : [Readonly<Record<Slot<K>, string | number>>]
const placeholder = /\{([A-Za-z_]\w*)\}/g

export function isMessageKey(key: string): key is MessageKey {
  return Object.prototype.hasOwnProperty.call(catalogRows, key)
}

function render(template: string, key: MessageKey, values: Values = {}): string {
  return template.replace(placeholder, (_token, name: string) => {
    if (!Object.prototype.hasOwnProperty.call(values, name)) throw new RangeError(`Missing {${name}} in "${key}"`)
    return String(values[name])
  })
}

export function translate<K extends MessageKey>(locale: Locale, key: K, ...args: Arguments<K>): string {
  return render(catalogRows[key][localeTags.indexOf(locale)], key, args[0])
}

const features = { web, mobile, native }
type Feature = keyof typeof features

/** Prefer the surface's reviewed wording when a short English label has multiple senses. */
export function translatorFor(feature: Feature, locale: Locale) {
  const rows: Readonly<Record<string, CatalogRow>> = features[feature]
  const index = localeTags.indexOf(locale)
  return <K extends MessageKey>(key: K, ...args: Arguments<K>): string =>
    render((Object.hasOwn(rows, key) ? rows[key] : catalogRows[key])[index], key, args[0])
}

type CountKey = Extract<MessageKey, `${string}{count}${string}`>
type Forms<K extends CountKey> = Readonly<Partial<Record<Intl.LDMLPluralRule, K>> & { other: K }>

function roundedPluralCount(count: number): number {
  if (typeof Intl === "undefined") return Math.round(Math.abs(count) * 1000) / 1000
  return Number(new Intl.NumberFormat("en", {useGrouping:false}).format(Math.abs(count)))
}

// Hermes can provide localized number formatting without implementing PluralRules.
function cardinalCategory(locale: Locale, count: number): Intl.LDMLPluralRule {
  if (typeof Intl !== "undefined" && typeof Intl.PluralRules === "function") return new Intl.PluralRules(locale).select(count)
  return fallbackCategory(locale, roundedPluralCount(count))
}

function fallbackCategory(locale: Locale, value: number): Intl.LDMLPluralRule {
  switch (locale) {
    case "fr":
      if (value < 2) return "one"
      return millionCategory(value)
    case "es":
      return value === 1 ? "one" : millionCategory(value)
    case "en": return value === 1 ? "one" : "other"
    default: return "other"
  }
}

function millionCategory(value: number): Intl.LDMLPluralRule {
  return value > 0 && value % 1_000_000 === 0 ? "many" : "other"
}

export function translatePlural<K extends CountKey>(locale: Locale, forms: Forms<K>, count: number,
  ...args: [Exclude<Slot<K>, "count">] extends [never] ? [] : [Readonly<Record<Exclude<Slot<K>, "count">, string | number>>]
): string {
  const category = cardinalCategory(locale, count)
  const key = forms[category] ?? forms.other
  return render(catalogRows[key][localeTags.indexOf(locale)], key, { ...args[0], count: typeof Intl === "undefined" ? String(count) : new Intl.NumberFormat(locale).format(count) })
}

function slots(template: string): string {
  return [...new Set(Array.from(template.matchAll(placeholder), match => match[1]))].sort().join(",")
}

function validateRow(key: string, row: readonly string[], issues: string[]): void {
  const expectedSlots = slots(key)
  if (row.length !== localeTags.length || row[0] !== key) issues.push(`Invalid English source or row length for "${key}"`)
  for (const [index, tag] of localeTags.entries()) {
    const value = row[index]
    if (!value?.trim()) issues.push(`Missing ${tag} translation for "${key}"`)
    else if (/[{}]/.test(value.replace(placeholder, "")) || expectedSlots !== slots(value)) issues.push(`Mismatched ${tag} placeholders for "${key}"`)
  }
}

/** Validate translator inputs against the source inventory without falling back to English. */
export function validateCatalog(rows: Readonly<Record<string, readonly string[]>>, expectedKeys: readonly string[]): string[] {
  const issues: string[] = []
  for (const key of expectedKeys) {
    if (!Object.prototype.hasOwnProperty.call(rows, key)) {
      issues.push(`Missing key "${key}"`)
      continue
    }
    validateRow(key, rows[key], issues)
  }
  return issues
}

type PlainKey = Exclude<MessageKey, `${string}{${string}`>;
function isPlainKey(value: string): value is PlainKey {
  return !value.includes('{') && isMessageKey(value);
}

/** Only call for app-owned status or diagnostic messages. Financial and user data are displayed verbatim. */
export function systemMessage(t: ReturnType<typeof translatorFor>, message: string): string {
  return isPlainKey(message) ? t(message) : message;
}
