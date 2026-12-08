/**
 * Contrast (WCAG 2.2) and the CSS variables a project's brand color sets on the hosted pages
 * (docs/DESIGN_SYSTEM.md §5). Pure functions: safe in server code, client components and tests.
 */

/** A brand color as stored: `#` and six lowercase hex digits. */
export const HEX_COLOR = /^#[0-9a-f]{6}$/

/** Text on a brand-colored button: white, or the near-black of the design tokens. */
export const LIGHT_TEXT = "#ffffff"
export const DARK_TEXT = "#09090b"

/** WCAG 2.2 AA for normal text (SC 1.4.3). */
export const MIN_TEXT_CONTRAST = 4.5

/** Relative luminance of a `#rrggbb` color (WCAG 2.2 definition, sRGB). */
export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const channel = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Contrast ratio of two `#rrggbb` colors, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (high + 0.05) / (low + 0.05)
}

/** The text color with more contrast on `background`, and that contrast. */
export function readableText(background: string): { color: string; ratio: number } {
  const light = contrastRatio(LIGHT_TEXT, background)
  const dark = contrastRatio(DARK_TEXT, background)
  return light >= dark ? { color: LIGHT_TEXT, ratio: light } : { color: DARK_TEXT, ratio: dark }
}

/** Whether button text on `color` can reach 4.5:1. */
export function isReadableBrandColor(color: string): boolean {
  return HEX_COLOR.test(color) && readableText(color).ratio >= MIN_TEXT_CONTRAST
}

/**
 * The accent variables for a brand color, to put on the element around a hosted page: buttons use the
 * color with readable text, and on hover move away from the text color, so the contrast only grows.
 * Undefined (the EZ Auth accent) when there is no color or it is not readable.
 */
export function brandVariables(color: string | null | undefined): Record<string, string> | undefined {
  if (!color || !isReadableBrandColor(color)) return undefined
  const text = readableText(color).color
  const away = text === LIGHT_TEXT ? "#000000" : "#ffffff"
  return {
    "--accent": color,
    "--accent-hover": `color-mix(in srgb, ${color} 85%, ${away})`,
    "--accent-fg": text,
  }
}
