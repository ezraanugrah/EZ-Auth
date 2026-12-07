/** Accessibility wiring of the components, checked on server-rendered HTML. */
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Alert } from "./alert.tsx"
import { SocialButton } from "./auth.tsx"
import { StatusDot } from "./badge.tsx"
import { Button } from "./button.tsx"
import { Field } from "./field.tsx"
import { Input } from "./input.tsx"
import { PasswordInput } from "./password-input.tsx"

const parse = (html: string) => {
  const attr = (tag: string, name: string) => new RegExp(`<${tag}[^>]*\\s${name}="([^"]*)"`).exec(html)?.[1]
  return { html, attr }
}

describe("Field", () => {
  it("links the label, help and error to the control", () => {
    const { html, attr } = parse(
      renderToStaticMarkup(
        <Field label="Email" help="We never share it." error="Enter an email address.">
          <Input name="email" autoComplete="email" />
        </Field>,
      ),
    )
    const id = attr("input", "id")
    expect(id).toBeTruthy()
    expect(attr("label", "for")).toBe(id)
    const describedBy = attr("input", "aria-describedby")?.split(" ") ?? []
    expect(describedBy).toEqual([`${id}-error`, `${id}-help`])
    for (const part of describedBy) expect(html).toContain(`id="${part}"`)
    expect(attr("input", "aria-invalid")).toBe("true")
  })

  it("leaves the control valid and undescribed without help or error", () => {
    const { attr } = parse(
      renderToStaticMarkup(
        <Field label="Name">
          <Input />
        </Field>,
      ),
    )
    expect(attr("input", "aria-describedby")).toBeUndefined()
    expect(attr("input", "aria-invalid")).toBeUndefined()
  })
})

describe("Button", () => {
  it("defaults to type=button", () => {
    expect(parse(renderToStaticMarkup(<Button>Save</Button>)).attr("button", "type")).toBe("button")
  })

  it("is disabled and busy while loading, keeping its label", () => {
    const { html, attr } = parse(renderToStaticMarkup(<Button loading>Save</Button>))
    expect(html).toMatch(/<button[^>]*\sdisabled=""/)
    expect(attr("button", "aria-busy")).toBe("true")
    expect(html).toContain("Save")
    // The spinner is decorative here: the button itself says it is busy.
    expect(html).not.toContain('role="status"')
  })
})

describe("PasswordInput", () => {
  it("starts hidden with a labelled toggle", () => {
    const { attr } = parse(renderToStaticMarkup(<PasswordInput autoComplete="current-password" />))
    expect(attr("input", "type")).toBe("password")
    expect(attr("input", "autoComplete") ?? attr("input", "autocomplete")).toBe("current-password")
    expect(attr("button", "aria-label")).toBe("Show password")
    expect(attr("button", "aria-pressed")).toBe("false")
  })
})

describe("status components", () => {
  it("announces danger alerts and keeps others polite", () => {
    expect(renderToStaticMarkup(<Alert variant="danger" title="That link has expired." />)).toContain(
      'role="alert"',
    )
    expect(renderToStaticMarkup(<Alert title="Saved." />)).toContain('role="status"')
  })

  it("never shows status by color alone", () => {
    expect(renderToStaticMarkup(<StatusDot status="success">Active</StatusDot>)).toContain("Active")
  })

  it("names the provider on social buttons", () => {
    expect(renderToStaticMarkup(<SocialButton provider="github" />)).toContain("Continue with GitHub")
  })
})
