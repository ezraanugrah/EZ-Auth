export { handleProjectRequest } from "./http.ts"
export { PROJECT_REF, projectLoader } from "./load-project.ts"
export {
  buildProjectAuth,
  createTenantRuntime,
  type EmailMessage,
  MAGIC_LINK_MINUTES,
  type OAuthClientInput,
  PROJECT_EMAIL_LINK_MINUTES,
  type ProjectAuth,
  projectBasePath,
  type TenantProject,
  type TenantRuntime,
  type TenantRuntimeOptions,
} from "./project-auth.ts"
export { projectRateLimitStorage, type RateLimitStorage } from "./rate-limit.ts"
export { type AdapterFactory, PROJECT_FIELD, scopedAdapter, TenancyError } from "./scoped-adapter.ts"
export { type SocialCredential, type SocialCredentials, socialCredentialsLoader } from "./social.ts"
export { IDENTITY_MODELS, tenancyPlugin } from "./tenancy-plugin.ts"
