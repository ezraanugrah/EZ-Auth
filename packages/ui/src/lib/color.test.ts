import { describe, expect, it } from "vitest"
import {
  brandVariables,
  contrastRatio,
  DARK_TEXT,
  isReadableBrandColor,
  LIGHT_TEXT,
  readableText,
} from "./color.ts"

describe("brand colors", () => {
  it("measures contrast as WCAG 2.2 does", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5)
    expect(contrastRatio("#ffffff", "#ffffff")).toBe(1)
  })

  it("picks the text color with more contrast", () => {
    expect(readableText("#2563eb")).toMatchObject({ color: LIGHT_TEXT })
    expect(readableText("#facc15")).toMatchObject({ color: DARK_TEXT })
    expect(readableText("#2563eb").ratio).toBeGreaterThanOrEqual(4.5)
  })

  it("refuses mid-tone colors that no button text can reach 4.5:1 on, and malformed values", () => {
    expect(isReadableBrandColor("#2563eb")).toBe(true)
    expect(isReadableBrandColor("#facc15")).toBe(true)
    // #777777 reaches 4.48:1 with white and 4.44:1 with the near-black text.
    expect(isReadableBrandColor("#777777")).toBe(false)
    for (const value of ["#FFF", "2563eb", "#2563EB", "red", "#2563eb;"]) {
      expect(isReadableBrandColor(value)).toBe(false)
    }
  })

  it("sets the accent variables only for readable colors, with hover moving away from the text", () => {
    expect(brandVariables("#2563eb")).toEqual({
      "--accent": "#2563eb",
      "--accent-hover": "color-mix(in srgb, #2563eb 85%, #000000)",
      "--accent-fg": LIGHT_TEXT,
    })
    expect(brandVariables("#facc15")?.["--accent-hover"]).toBe("color-mix(in srgb, #facc15 85%, #ffffff)")
    expect(brandVariables("#777777")).toBeUndefined()
    expect(brandVariables(null)).toBeUndefined()
    expect(brandVariables("url(x)")).toBeUndefined()
  })
})
