import { describe, expect, it } from "vitest"
import { isLocale, localeTags, matchLocale, selfNames } from "../shared/i18n/locales"

describe("account language matching", () => {
  it.each([
    [["de-DE", "fr-CA", "ja"], "fr"],
    [["???", "es-MX"], "es"],
    [["zh-Hans-HK"], "zh-Hans"],
    [["zh-Hant-CN"], "zh-Hant"],
    [["zh-TW"], "zh-Hant"],
    [["ZH-hk"], "zh-Hant"],
    [["zh-MO-u-nu-hanidec"], "zh-Hant"],
    [["zh"], "zh-Hans"],
    [["zh-SG"], "zh-Hans"],
    [["de-DE"], "en"],
    [[], "en"],
  ] as const)("matches device preferences %j to %s", (tags, expected) => {
    expect(matchLocale(tags)).toBe(expected)
  })

  it("lists the six choices by self-name and accepts only canonical account values", () => {
    expect(localeTags.map(tag => selfNames[tag])).toEqual(["English", "简体中文", "繁體中文", "日本語", "Français", "Español"])
    expect(localeTags.every(isLocale)).toBe(true)
    for (const invalid of ["fr-CA", "JA", "zh", "de", "", null, true, {}]) expect(isLocale(invalid)).toBe(false)
  })
})
