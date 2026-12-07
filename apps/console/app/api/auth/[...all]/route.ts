import { authConfigured, consoleAuth } from "../../../../lib/server"

/** The console's Better Auth API: developer sign-up, sign-in, sessions, verification and reset. Node.js runtime. */
export const dynamic = "force-dynamic"

async function handle(request: Request) {
  if (!authConfigured()) {
    return Response.json(
      { error: "not_configured" },
      { status: 503, headers: { "cache-control": "no-store" } },
    )
  }
  return consoleAuth().handler(request)
}

export { handle as GET, handle as POST }
