/** Accessibility wiring of the components, checked on server-rendered HTML. */
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { Alert } from "./alert.tsx"
import { AppShell, NavLink, NavSection } from "./app-shell.tsx"
import { SocialButton } from "./auth.tsx"
import { Avatar, initials } from "./avatar.tsx"
import { StatusDot } from "./badge.tsx"
import { Button } from "./button.tsx"
import { Field } from "./field.tsx"
import { Input } from "./input.tsx"
import { PasswordInput } from "./password-input.tsx"
import { TabLink, TabNav } from "./tab-nav.tsx"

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

describe("AppShell and NavLink", () => {
  it("has a skip link to the main content and the three landmarks", () => {
    const html = renderToStaticMarkup(
      <AppShell header={<span>Logo</span>} sidebar={<span>Nav</span>}>
        <h1>Page</h1>
      </AppShell>,
    )
    expect(html).toMatch(/<a href="#main"[^>]*>Skip to content<\/a>/)
    expect(html).toContain("<header")
    expect(html).toContain('<main id="main" tabindex="-1"')
    expect(html.indexOf("Skip to content")).toBeLessThan(html.indexOf("<header"))
  })

  it("marks only the current page", () => {
    const html = renderToStaticMarkup(
      <NavSection label="Console">
        <li>
          <NavLink href="/a" active>
            A
          </NavLink>
        </li>
        <li>
          <NavLink href="/b">B</NavLink>
        </li>
      </NavSection>,
    )
    expect(html).toContain('<nav aria-label="Console">')
    expect(html).toMatch(/<a aria-current="page"[^>]*href="\/a"/)
    expect(html.match(/aria-current/g)).toHaveLength(1)
  })
})

describe("TabNav", () => {
  it("is a named navigation landmark that marks only the current tab", () => {
    const html = renderToStaticMarkup(
      <TabNav label="Project">
        <TabLink href="/setup" active>
          Setup
        </TabLink>
        <TabLink href="/branding">Branding</TabLink>
      </TabNav>,
    )
    expect(html).toMatch(/^<nav aria-label="Project"[^>]*><ul[^>]*><li[^>]*><a aria-current="page"/)
    expect(html).toMatch(/<a aria-current="page"[^>]*href="\/setup"/)
    expect(html.match(/aria-current/g)).toHaveLength(1)
  })
})

describe("Avatar", () => {
  it("shows initials and hides itself from screen readers", () => {
    expect(initials("Ada Lovelace")).toBe("AL")
    expect(initials("  cher  ")).toBe("C")
    expect(initials("Grace Brewster Murray Hopper")).toBe("GH")
    expect(initials("", "dev@example.com")).toBe("D")
    expect(initials(null, null)).toBe("?")
    expect(renderToStaticMarkup(<Avatar name="Ada Lovelace" />)).toMatch(
      /^<span aria-hidden="true"[^>]*>AL<\/span>$/,
    )
  })
})
