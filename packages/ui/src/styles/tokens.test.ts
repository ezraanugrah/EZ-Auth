/**
 * WCAG 2.2 AA contrast of the design tokens, in both themes (docs/DESIGN_SYSTEM.md §2.1):
 * text 4.5:1 (SC 1.4.3), control borders and the focus ring 3:1 (SC 1.4.11).
 */
import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { contrastRatio } from "../lib/color.ts"

const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8")

/** `--name: light-dark(#light, #dark)` → { name: [light, dark] } */
const tokens = Object.fromEntries(
  [...css.matchAll(/--([a-z-]+):\s*light-dark\((#[0-9a-f]{6}),\s*(#[0-9a-f]{6})\)/gi)].map((m) => [
    m[1] as string,
    [m[2] as string, m[3] as string] as const,
  ]),
)

const contrast = contrastRatio

type Pair = [foreground: string, background: string, minimum: number]
const on = (foregrounds: string[], backgrounds: string[], minimum: number): Pair[] =>
  foregrounds.flatMap((fg) => backgrounds.map((bg): Pair => [fg, bg, minimum]))

const pairs: Pair[] = [
  ...on(["text", "text-muted"], ["bg", "surface", "muted"], 4.5),
  // Links and status text (always with an icon or word, never color alone).
  ...on(["accent", "link", "success", "warning", "danger"], ["bg", "surface"], 4.5),
  ...on(["accent-fg"], ["accent", "accent-hover"], 4.5),
  ...on(["danger-fg"], ["danger"], 4.5),
  // Borders of inputs, checkboxes and switches, and the focus ring.
  ...on(["border-strong", "accent", "focus"], ["bg", "surface", "muted"], 3),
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
        "focus",
        "link",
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
