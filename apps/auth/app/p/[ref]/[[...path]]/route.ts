import { handleProjectRequest } from "@ezauth/tenancy"
import { tenantRuntime } from "../../../../lib/tenant-runtime"

/** Every project's auth endpoints: `/p/<ref>/…` (sign-in, sessions, OAuth 2.1 / OIDC). Node.js runtime. */
export const dynamic = "force-dynamic"

type Context = { params: Promise<{ ref: string }> }

async function handle(request: Request, { params }: Context) {
  const { ref } = await params
  return handleProjectRequest(tenantRuntime(), request, ref)
}

export { handle as GET, handle as POST }
