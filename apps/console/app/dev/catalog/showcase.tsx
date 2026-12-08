import {
  Alert,
  AuthCard,
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Checkbox,
  CodeBlock,
  CopyField,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
  Divider,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  Input,
  Label,
  Logo,
  NavLink,
  NavSection,
  PageHeader,
  PasswordInput,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
  Skeleton,
  SocialButton,
  Spinner,
  StatusDot,
  Switch,
  TabLink,
  TabNav,
  Textarea,
  Tooltip,
} from "@ezauth/ui"
import {
  AppWindow,
  ChevronDown,
  CircleCheck,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Plus,
  Settings,
  Trash2,
} from "lucide-react"
import type { ReactNode } from "react"

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid gap-3">
      <h3 className="text-xs font-medium tracking-wide text-text-muted uppercase">{title}</h3>
      {children}
    </div>
  )
}

const envSnippet = `EZAUTH_ISSUER=https://ez-auth-id.vercel.app/p/p_demo1234
EZAUTH_CLIENT_ID=app_demo5678
EZAUTH_CLIENT_SECRET=<shown once in the console>`

/** One full set of examples; `idPrefix` keeps form IDs unique when the set is shown twice. */
export function Showcase({ idPrefix }: { idPrefix: string }) {
  return (
    <>
      <Group title="Brand">
        <Logo />
      </Group>

      <Group title="Buttons">
        <div className="flex flex-wrap items-center gap-2">
          <Button>Create project</Button>
          <Button variant="secondary">Cancel</Button>
          <Button variant="ghost">Learn more</Button>
          <Button variant="destructive">Delete project</Button>
          <Button loading>Saving</Button>
          <Button disabled variant="secondary">
            Disabled
          </Button>
          <Tooltip content="New application">
            <Button size="icon" variant="secondary" aria-label="New application">
              <Plus aria-hidden />
            </Button>
          </Tooltip>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm">Small</Button>
          <Button size="md">Medium</Button>
          <Button size="lg">Large</Button>
        </div>
      </Group>

      <Group title="Forms">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Project name" help="Shown on your sign-in pages.">
            <Input name={`${idPrefix}-name`} placeholder="Acme" />
          </Field>
          <Field label="Email" error="Enter an email address, like you@example.com.">
            <Input name={`${idPrefix}-email`} type="email" autoComplete="email" defaultValue="you@" />
          </Field>
          <Field label="Password">
            <PasswordInput name={`${idPrefix}-password`} autoComplete="current-password" />
          </Field>
          <Field label="Redirect URIs" help="One per line. Matched exactly.">
            <Textarea name={`${idPrefix}-uris`} defaultValue="https://app.example.com/api/auth/callback" />
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-2">
            <Checkbox id={`${idPrefix}-terms`} defaultChecked />
            <Label htmlFor={`${idPrefix}-terms`}>Require email verification</Label>
          </div>
          <div className="flex items-center gap-2">
            <Switch id={`${idPrefix}-github`} defaultChecked />
            <Label htmlFor={`${idPrefix}-github`}>GitHub sign-in</Label>
          </div>
          <div className="flex items-center gap-2">
            <Switch id={`${idPrefix}-google`} />
            <Label htmlFor={`${idPrefix}-google`}>Google sign-in</Label>
          </div>
        </div>
      </Group>

      <Group title="Feedback">
        <div className="flex flex-wrap items-center gap-2">
          <Badge>Development</Badge>
          <Badge variant="accent">Production</Badge>
          <Badge variant="success">
            <CircleCheck aria-hidden /> Verified
          </Badge>
          <Badge variant="warning">Expires in 3 days</Badge>
          <Badge variant="danger">Banned</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <StatusDot status="success">Active</StatusDot>
          <StatusDot status="warning">Expiring</StatusDot>
          <StatusDot status="danger">Revoked</StatusDot>
          <StatusDot status="neutral">Disabled</StatusDot>
          <Spinner />
        </div>
        <div className="grid gap-3">
          <Alert title="Check your email">We sent a verification link to you@example.com.</Alert>
          <Alert variant="success" title="Application created" />
          <Alert variant="warning" title="This key expires in 3 days">
            Rotate it before then.
          </Alert>
          <Alert variant="danger" title="That link has expired.">
            Request a new one.
          </Alert>
        </div>
        <div className="grid gap-2">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
        <EmptyState
          icon={AppWindow}
          title="No applications yet"
          description="Create an application to get a client ID for your Next.js app."
          action={<Button size="sm">New application</Button>}
        />
      </Group>

      <Group title="Overlays">
        <div className="flex flex-wrap items-center gap-2">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="secondary">Open dialog</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogTitle>Rotate client secret?</DialogTitle>
              <DialogDescription>
                The current secret stops working at once. Apps using it must be updated.
              </DialogDescription>
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="secondary">Cancel</Button>
                </DialogClose>
                <Button variant="destructive">Rotate secret</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="secondary">
                Acme team <ChevronDown aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>you@example.com</DropdownMenuLabel>
              <DropdownMenuItem>
                <Settings aria-hidden /> Settings
              </DropdownMenuItem>
              <DropdownMenuItem>
                <LogOut aria-hidden /> Sign out
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem destructive>
                <Trash2 aria-hidden /> Delete team
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </Group>

      <Group title="Layout">
        <PageHeader
          title="Applications"
          description="Apps that sign users in with this project."
          actions={<Button size="sm">New application</Button>}
        />
        <Card>
          <CardHeader>
            <CardTitle>Acme Web</CardTitle>
            <CardDescription>Web application · created 7 Dec 2026</CardDescription>
          </CardHeader>
          <CardContent>
            <CopyField label="Client ID" value="app_demo5678" />
          </CardContent>
          <CardFooter>
            <Button size="sm" variant="secondary">
              Settings
            </Button>
          </CardFooter>
        </Card>
      </Group>

      <Group title="Navigation">
        <div className="flex flex-wrap items-start gap-6">
          <div className="w-60 rounded-card border border-border bg-surface p-3">
            <NavSection label={`Example navigation (${idPrefix})`}>
              <li>
                <NavLink href="#overview" active>
                  <LayoutDashboard aria-hidden strokeWidth={1.75} />
                  Overview
                </NavLink>
              </li>
              <li>
                <NavLink href="#projects">
                  <FolderKanban aria-hidden strokeWidth={1.75} />
                  Projects
                </NavLink>
              </li>
            </NavSection>
          </div>
          <TabNav label={`Example tabs (${idPrefix})`} className="w-72">
            <TabLink href="#setup" active>
              Setup
            </TabLink>
            <TabLink href="#sign-in-methods">Sign-in methods</TabLink>
            <TabLink href="#branding">Branding</TabLink>
          </TabNav>
          <div className="flex items-center gap-2">
            <Avatar name="Ada Lovelace" />
            <Avatar email="dev@example.com" />
          </div>
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="secondary">Open drawer</Button>
            </SheetTrigger>
            <SheetContent>
              <SheetTitle>Menu</SheetTitle>
              <SheetDescription>Pages of the console</SheetDescription>
            </SheetContent>
          </Sheet>
        </div>
      </Group>

      <Group title="Developer">
        <CopyField label="Issuer" value="https://ez-auth-id.vercel.app/p/p_demo1234" />
        <CodeBlock title=".env.local" code={envSnippet} />
      </Group>

      <Group title="Hosted sign-in">
        <AuthCard
          title="Sign in to Acme"
          description="to continue to Acme Web"
          footer={
            <>
              No account? <span className="font-medium text-accent">Sign up</span>
            </>
          }
        >
          <div className="grid gap-3">
            <SocialButton provider="github" />
            <SocialButton provider="google" />
          </div>
          <Divider />
          <div className="grid gap-4">
            <Field label="Email">
              <Input name={`${idPrefix}-signin-email`} type="email" autoComplete="email" />
            </Field>
            <Field label="Password">
              <PasswordInput name={`${idPrefix}-signin-password`} autoComplete="current-password" />
            </Field>
            <Button className="w-full">Continue</Button>
          </div>
        </AuthCard>
      </Group>
    </>
  )
}
