CREATE SCHEMA "console";
--> statement-breakpoint
CREATE SCHEMA "identity";
--> statement-breakpoint
CREATE TABLE "console"."account" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"account_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_provider_account_key" UNIQUE("provider_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "console"."api_key" (
	"id" uuid PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"prefix" text NOT NULL,
	"hash" text NOT NULL,
	"last_four" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "api_key_hash_key" UNIQUE("hash")
);
--> statement-breakpoint
CREATE TABLE "console"."audit_event" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"project_id" uuid,
	"actor_type" text NOT NULL,
	"actor_id" text,
	"action" text NOT NULL,
	"target" text,
	"ip_hash" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "audit_event_actor_type_check" CHECK ("console"."audit_event"."actor_type" in ('developer', 'end_user', 'api_key', 'system'))
);
--> statement-breakpoint
CREATE TABLE "console"."invitation" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"email" text NOT NULL,
	"role" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"inviter_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "console"."member" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "member_organization_user_key" UNIQUE("organization_id","user_id"),
	CONSTRAINT "member_role_check" CHECK ("console"."member"."role" in ('owner', 'admin', 'member'))
);
--> statement-breakpoint
CREATE TABLE "console"."organization" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"logo" text,
	"metadata" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_slug_key" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "console"."project" (
	"id" uuid PRIMARY KEY NOT NULL,
	"ref" text NOT NULL,
	"organization_id" text NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"environment" text DEFAULT 'development' NOT NULL,
	"config_version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "project_ref_key" UNIQUE("ref"),
	CONSTRAINT "project_organization_slug_key" UNIQUE("organization_id","slug"),
	CONSTRAINT "project_environment_check" CHECK ("console"."project"."environment" in ('development', 'production')),
	CONSTRAINT "project_ref_check" CHECK ("console"."project"."ref" ~ '^p_[a-z0-9]{8,32}$')
);
--> statement-breakpoint
CREATE TABLE "console"."project_settings" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"methods" jsonb DEFAULT '{"password":true}'::jsonb NOT NULL,
	"session_ttl" integer DEFAULT 604800 NOT NULL,
	"refresh_ttl" integer DEFAULT 2592000 NOT NULL,
	"brand" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"allowed_origins" text[] DEFAULT '{}'::text[] NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_settings_session_ttl_check" CHECK ("console"."project_settings"."session_ttl" between 300 and 7776000),
	CONSTRAINT "project_settings_refresh_ttl_check" CHECK ("console"."project_settings"."refresh_ttl" between 3600 and 31536000)
);
--> statement-breakpoint
CREATE TABLE "console"."rate_limit" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL,
	CONSTRAINT "rate_limit_key_key" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "console"."session" (
	"id" text PRIMARY KEY NOT NULL,
	"token" text NOT NULL,
	"user_id" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"active_organization_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_token_key" UNIQUE("token")
);
--> statement-breakpoint
CREATE TABLE "console"."social_connection" (
	"id" uuid PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"client_id" text NOT NULL,
	"client_secret_jwe" text NOT NULL,
	"key_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "social_connection_project_provider_key" UNIQUE("project_id","provider"),
	CONSTRAINT "social_connection_provider_check" CHECK ("console"."social_connection"."provider" in ('github', 'google'))
);
--> statement-breakpoint
CREATE TABLE "console"."user" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_email_key" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "console"."verification" (
	"id" text PRIMARY KEY NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "identity"."account" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"provider_id" text NOT NULL,
	"account_id" text NOT NULL,
	"access_token" text,
	"refresh_token" text,
	"id_token" text,
	"access_token_expires_at" timestamp with time zone,
	"refresh_token_expires_at" timestamp with time zone,
	"scope" text,
	"password" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_project_provider_account_key" UNIQUE("project_id","provider_id","account_id")
);
--> statement-breakpoint
CREATE TABLE "identity"."jwks" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"public_key" text NOT NULL,
	"private_key" text NOT NULL,
	"alg" text,
	"crv" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "identity"."oauth_access_token" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"token" text NOT NULL,
	"client_id" text NOT NULL,
	"session_id" text,
	"user_id" text,
	"reference_id" text,
	"authorization_code_id" text,
	"refresh_id" text,
	"resources" text[],
	"requested_user_info_claims" text[],
	"scopes" text[] NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked" timestamp with time zone,
	"confirmation" jsonb,
	CONSTRAINT "oauth_access_token_project_token_key" UNIQUE("project_id","token")
);
--> statement-breakpoint
CREATE TABLE "identity"."oauth_client" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"client_id" text NOT NULL,
	"client_secret" text,
	"client_discovery_id" text,
	"disabled" boolean DEFAULT false,
	"skip_consent" boolean,
	"enable_end_session" boolean,
	"subject_type" text,
	"scopes" text[],
	"client_credentials_scopes" text[],
	"user_id" text,
	"name" text,
	"uri" text,
	"icon" text,
	"contacts" text[],
	"tos" text,
	"policy" text,
	"software_id" text,
	"software_version" text,
	"software_statement" text,
	"redirect_uris" text[] NOT NULL,
	"post_logout_redirect_uris" text[],
	"backchannel_logout_uri" text,
	"backchannel_logout_session_required" boolean,
	"token_endpoint_auth_method" text,
	"application_type" text,
	"jwks" text,
	"jwks_uri" text,
	"grant_types" text[],
	"response_types" text[],
	"require_pkce" boolean,
	"dpop_bound_access_tokens" boolean DEFAULT false,
	"reference_id" text,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "oauth_client_project_client_key" UNIQUE("project_id","client_id")
);
--> statement-breakpoint
CREATE TABLE "identity"."oauth_client_assertion" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "identity"."oauth_client_resource" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"client_id" text NOT NULL,
	"resource_id" text NOT NULL,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "identity"."oauth_consent" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"client_id" text NOT NULL,
	"user_id" text,
	"reference_id" text,
	"resources" text[],
	"requested_user_info_claims" text[],
	"scopes" text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "identity"."oauth_refresh_token" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"token" text NOT NULL,
	"client_id" text NOT NULL,
	"session_id" text,
	"user_id" text NOT NULL,
	"reference_id" text,
	"authorization_code_id" text,
	"resources" text[],
	"requested_user_info_claims" text[],
	"scopes" text[] NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked" timestamp with time zone,
	"rotated_at" timestamp with time zone,
	"rotation_replay_response" text,
	"rotation_replay_expires_at" timestamp with time zone,
	"auth_time" timestamp with time zone,
	"confirmation" jsonb,
	CONSTRAINT "oauth_refresh_token_project_token_key" UNIQUE("project_id","token"),
	CONSTRAINT "oauth_refresh_token_project_id_key" UNIQUE("project_id","id")
);
--> statement-breakpoint
CREATE TABLE "identity"."oauth_resource" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"identifier" text NOT NULL,
	"name" text NOT NULL,
	"access_token_ttl" integer,
	"refresh_token_ttl" integer,
	"signing_algorithm" text,
	"signing_key_id" text,
	"allowed_scopes" text[],
	"custom_claims" jsonb,
	"dpop_bound_access_tokens_required" boolean DEFAULT false,
	"disabled" boolean DEFAULT false,
	"policy_version" integer,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "oauth_resource_project_identifier_key" UNIQUE("project_id","identifier")
);
--> statement-breakpoint
CREATE TABLE "identity"."rate_limit" (
	"project_id" uuid NOT NULL,
	"key" text NOT NULL,
	"count" integer NOT NULL,
	"last_request" bigint NOT NULL,
	CONSTRAINT "rate_limit_pkey" PRIMARY KEY("project_id","key")
);
--> statement-breakpoint
CREATE TABLE "identity"."session" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"token" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" text,
	"user_agent" text,
	"impersonated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_project_token_key" UNIQUE("project_id","token"),
	CONSTRAINT "session_project_id_key" UNIQUE("project_id","id")
);
--> statement-breakpoint
CREATE TABLE "identity"."user" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"role" text,
	"banned" boolean DEFAULT false,
	"ban_reason" text,
	"ban_expires" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_project_email_key" UNIQUE("project_id","email"),
	CONSTRAINT "user_project_id_key" UNIQUE("project_id","id")
);
--> statement-breakpoint
CREATE TABLE "identity"."verification" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" uuid NOT NULL,
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "console"."account" ADD CONSTRAINT "account_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "console"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "console"."api_key" ADD CONSTRAINT "api_key_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "console"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "console"."api_key" ADD CONSTRAINT "api_key_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "console"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "console"."audit_event" ADD CONSTRAINT "audit_event_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "console"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "console"."audit_event" ADD CONSTRAINT "audit_event_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "console"."project"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "console"."invitation" ADD CONSTRAINT "invitation_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "console"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "console"."invitation" ADD CONSTRAINT "invitation_inviter_id_user_id_fk" FOREIGN KEY ("inviter_id") REFERENCES "console"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "console"."member" ADD CONSTRAINT "member_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "console"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "console"."member" ADD CONSTRAINT "member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "console"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "console"."project" ADD CONSTRAINT "project_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "console"."organization"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "console"."project_settings" ADD CONSTRAINT "project_settings_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "console"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "console"."session" ADD CONSTRAINT "session_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "console"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "console"."social_connection" ADD CONSTRAINT "social_connection_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "console"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."account" ADD CONSTRAINT "account_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "console"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."account" ADD CONSTRAINT "account_user_fk" FOREIGN KEY ("project_id","user_id") REFERENCES "identity"."user"("project_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."jwks" ADD CONSTRAINT "jwks_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "console"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."oauth_access_token" ADD CONSTRAINT "oauth_access_token_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "console"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."oauth_access_token" ADD CONSTRAINT "oauth_access_token_client_fk" FOREIGN KEY ("project_id","client_id") REFERENCES "identity"."oauth_client"("project_id","client_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."oauth_access_token" ADD CONSTRAINT "oauth_access_token_user_fk" FOREIGN KEY ("project_id","user_id") REFERENCES "identity"."user"("project_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."oauth_access_token" ADD CONSTRAINT "oauth_access_token_refresh_fk" FOREIGN KEY ("project_id","refresh_id") REFERENCES "identity"."oauth_refresh_token"("project_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."oauth_client" ADD CONSTRAINT "oauth_client_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "console"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."oauth_client_assertion" ADD CONSTRAINT "oauth_client_assertion_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "console"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."oauth_client_resource" ADD CONSTRAINT "oauth_client_resource_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "console"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."oauth_client_resource" ADD CONSTRAINT "oauth_client_resource_client_fk" FOREIGN KEY ("project_id","client_id") REFERENCES "identity"."oauth_client"("project_id","client_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."oauth_client_resource" ADD CONSTRAINT "oauth_client_resource_resource_fk" FOREIGN KEY ("project_id","resource_id") REFERENCES "identity"."oauth_resource"("project_id","identifier") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."oauth_consent" ADD CONSTRAINT "oauth_consent_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "console"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."oauth_consent" ADD CONSTRAINT "oauth_consent_client_fk" FOREIGN KEY ("project_id","client_id") REFERENCES "identity"."oauth_client"("project_id","client_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."oauth_consent" ADD CONSTRAINT "oauth_consent_user_fk" FOREIGN KEY ("project_id","user_id") REFERENCES "identity"."user"("project_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."oauth_refresh_token" ADD CONSTRAINT "oauth_refresh_token_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "console"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."oauth_refresh_token" ADD CONSTRAINT "oauth_refresh_token_client_fk" FOREIGN KEY ("project_id","client_id") REFERENCES "identity"."oauth_client"("project_id","client_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."oauth_refresh_token" ADD CONSTRAINT "oauth_refresh_token_user_fk" FOREIGN KEY ("project_id","user_id") REFERENCES "identity"."user"("project_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."oauth_resource" ADD CONSTRAINT "oauth_resource_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "console"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."rate_limit" ADD CONSTRAINT "rate_limit_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "console"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."session" ADD CONSTRAINT "session_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "console"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."session" ADD CONSTRAINT "session_user_fk" FOREIGN KEY ("project_id","user_id") REFERENCES "identity"."user"("project_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."user" ADD CONSTRAINT "user_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "console"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity"."verification" ADD CONSTRAINT "verification_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "console"."project"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_user_idx" ON "console"."account" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "api_key_project_idx" ON "console"."api_key" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "audit_event_organization_created_idx" ON "console"."audit_event" USING btree ("organization_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "audit_event_project_created_idx" ON "console"."audit_event" USING btree ("project_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "invitation_organization_idx" ON "console"."invitation" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "invitation_email_idx" ON "console"."invitation" USING btree ("email");--> statement-breakpoint
CREATE INDEX "member_user_idx" ON "console"."member" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "session_user_idx" ON "console"."session" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "verification_identifier_idx" ON "console"."verification" USING btree ("identifier");--> statement-breakpoint
CREATE INDEX "account_project_user_idx" ON "identity"."account" USING btree ("project_id","user_id");--> statement-breakpoint
CREATE INDEX "jwks_project_idx" ON "identity"."jwks" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "oauth_access_token_project_client_idx" ON "identity"."oauth_access_token" USING btree ("project_id","client_id");--> statement-breakpoint
CREATE INDEX "oauth_access_token_project_session_idx" ON "identity"."oauth_access_token" USING btree ("project_id","session_id");--> statement-breakpoint
CREATE INDEX "oauth_access_token_project_user_idx" ON "identity"."oauth_access_token" USING btree ("project_id","user_id");--> statement-breakpoint
CREATE INDEX "oauth_access_token_project_code_idx" ON "identity"."oauth_access_token" USING btree ("project_id","authorization_code_id");--> statement-breakpoint
CREATE INDEX "oauth_access_token_project_refresh_idx" ON "identity"."oauth_access_token" USING btree ("project_id","refresh_id");--> statement-breakpoint
CREATE INDEX "oauth_client_project_user_idx" ON "identity"."oauth_client" USING btree ("project_id","user_id");--> statement-breakpoint
CREATE INDEX "oauth_client_assertion_project_idx" ON "identity"."oauth_client_assertion" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "oauth_client_resource_project_client_idx" ON "identity"."oauth_client_resource" USING btree ("project_id","client_id");--> statement-breakpoint
CREATE INDEX "oauth_client_resource_project_resource_idx" ON "identity"."oauth_client_resource" USING btree ("project_id","resource_id");--> statement-breakpoint
CREATE INDEX "oauth_consent_project_client_idx" ON "identity"."oauth_consent" USING btree ("project_id","client_id");--> statement-breakpoint
CREATE INDEX "oauth_consent_project_user_idx" ON "identity"."oauth_consent" USING btree ("project_id","user_id");--> statement-breakpoint
CREATE INDEX "oauth_refresh_token_project_client_idx" ON "identity"."oauth_refresh_token" USING btree ("project_id","client_id");--> statement-breakpoint
CREATE INDEX "oauth_refresh_token_project_session_idx" ON "identity"."oauth_refresh_token" USING btree ("project_id","session_id");--> statement-breakpoint
CREATE INDEX "oauth_refresh_token_project_user_idx" ON "identity"."oauth_refresh_token" USING btree ("project_id","user_id");--> statement-breakpoint
CREATE INDEX "oauth_refresh_token_project_code_idx" ON "identity"."oauth_refresh_token" USING btree ("project_id","authorization_code_id");--> statement-breakpoint
CREATE INDEX "session_project_user_idx" ON "identity"."session" USING btree ("project_id","user_id");--> statement-breakpoint
CREATE INDEX "verification_project_identifier_idx" ON "identity"."verification" USING btree ("project_id","identifier");