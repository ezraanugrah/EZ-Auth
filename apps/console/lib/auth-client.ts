import { createAuthClient } from "better-auth/client"

/** Browser client for the console's auth API (same origin, `/api/auth`). */
export const authClient = createAuthClient({ basePath: "/api/auth" })

export { authErrorMessage } from "./auth-messages"
