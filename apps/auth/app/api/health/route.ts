export const dynamic = "force-dynamic"

/** Liveness check for deployments and monitoring. Says nothing about configuration or secrets. */
export function GET() {
  return Response.json({ status: "ok", app: "auth" }, { headers: { "Cache-Control": "no-store" } })
}
