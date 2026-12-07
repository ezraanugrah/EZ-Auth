/**
 * WCAG 2.2 AA contrast of the design tokens, in both themes (docs/DESIGN_SYSTEM.md §2.1):
 * text 4.5:1 (SC 1.4.3), control borders and the focus ring 3:1 (SC 1.4.11).
 */
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8")

/** `--name: light-dark(#light, #dark)` → { name: [light, dark] } */
const tokens = Object.fromEntries(
  [...css.matchAll(/--([a-z-]+):\s*light-dark\((#[0-9a-f]{6}),\s*(#[0-9a-f]{6})\)/gi)].map((m) => [
    m[1] as string,
    [m[2] as string, m[3] as string] as const,
  ]),
)

/** Relative luminance (WCAG 2.2 definition, sRGB). */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const channel = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (high + 0.05) / (low + 0.05)
}

type Pair = [foreground: string, background: string, minimum: number]
const on = (foregrounds: string[], backgrounds: string[], minimum: number): Pair[] =>
  foregrounds.flatMap((fg) => backgrounds.map((bg): Pair => [fg, bg, minimum]))

const pairs: Pair[] = [
  ...on(["text", "text-muted"], ["bg", "surface", "muted"], 4.5),
  // Links and status text (always with an icon or word, never color alone).
  ...on(["accent", "success", "warning", "danger"], ["bg", "surface"], 4.5),
  ...on(["accent-fg"], ["accent", "accent-hover"], 4.5),
  ...on(["danger-fg"], ["danger"], 4.5),
  // Borders of inputs, checkboxes and switches, and the focus ring.
  ...on(["border-strong", "accent"], ["bg", "surface", "muted"], 3),
]

describe("design tokens", () => {
  it("parses every color token as light-dark(#light, #dark)", () => {
    expect(Object.keys(tokens).sort()).toEqual(
      [
        "accent",
        "accent-fg",
        "accent-hover",
        "bg",
        "border",
        "border-strong",
        "danger",
        "danger-fg",
        "muted",
        "success",
        "surface",
        "text",
        "text-muted",
        "warning",
      ].sort(),
    )
  })

  it("computes the WCAG reference values", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5)
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2)
  })

  describe.each([
    ["light", 0],
    ["dark", 1],
  ] as const)("%s theme", (_, theme) => {
    it.each(pairs)("%s on %s ≥ %d:1", (fg, bg, minimum) => {
      const foreground = tokens[fg]?.[theme]
      const background = tokens[bg]?.[theme]
      expect(foreground && background).toBeTruthy()
      expect(contrast(foreground as string, background as string)).toBeGreaterThanOrEqual(minimum)
    })
  })
})
