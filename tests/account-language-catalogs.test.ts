import { describe, expect, it } from "vitest"
import {
  catalogRows, selfNames, translate, translatePlural, validateCatalog,
} from "../shared/i18n"
import web from "../shared/i18n/web"
import mobile from "../shared/i18n/mobile"
import native from "../shared/i18n/native"
import { languageRows } from "../shared/i18n/language"

describe("account language catalogs", () => {
  it("validates every feature row before merging shared phrases", () => {
    const modules = import.meta.glob<{ default: Record<string, readonly string[]> }>(
      ['../shared/i18n/mobile/*.ts', '../shared/i18n/web/*.ts'], { eager: true },
    )
    for (const feature of [languageRows, web, mobile, native, ...Object.values(modules).map(module => module.default)]) {
      expect(validateCatalog(feature, Object.keys(feature))).toEqual([])
    }
    const allKeys = new Set([languageRows, web, mobile, native].flatMap(feature => Object.keys(feature)))
    expect(new Set(Object.keys(catalogRows))).toEqual(allKeys)
  })

  it("identifies a missing key, a missing locale and a dropped Japanese placeholder", () => {
    expect(validateCatalog({
      "{amount} due": ["{amount} due", "应付 {amount}", "應付 {amount}", "支払額", "Montant dû : {amount}", ""],
    }, ["{amount} due", "Save"])).toEqual([
      'Mismatched ja placeholders for "{amount} due"',
      'Missing es translation for "{amount} due"',
      'Missing key "Save"',
    ])
  })

  it("rejects malformed placeholders even alongside every required placeholder", () => {
    const key = "{count} transactions"
    const row = [...catalogRows[key]]
    row[3] += " {total amount}"
    expect(validateCatalog({ [key]: row }, [key])).toEqual(['Mismatched ja placeholders for "{count} transactions"'])
  })

  it("keeps interpolated self-names intact in reordered text", () => {
    expect(translate("ja", "Language: {language}", { language: selfNames["zh-Hant"] })).toBe("言語：繁體中文")
  })

  it("uses the target language's plural rules and number formatting", () => {
    const forms = { one: "{count} transaction", other: "{count} transactions" } as const
    expect(translatePlural("en", forms, 0)).toBe("0 transactions")
    expect(translatePlural("fr", forms, 0)).toBe("0 opération")
    expect(translatePlural("ja", forms, 1200)).toBe("取引 1,200 件")
  })
})
