-- Composite foreign keys that null only their own column when the target row is deleted.
-- `ON DELETE SET NULL (column)` needs PostgreSQL 15+ and cannot be written in Drizzle's schema; a plain
-- `SET NULL` would also null `project_id`, which is NOT NULL. See src/schema/identity.ts.

-- A client an end user registered stays when that user is deleted.
ALTER TABLE "identity"."oauth_client" ADD CONSTRAINT "oauth_client_user_fk" FOREIGN KEY ("project_id","user_id") REFERENCES "identity"."user"("project_id","id") ON DELETE SET NULL ("user_id");
--> statement-breakpoint
-- Tokens outlive the hosted session that issued them (offline access).
ALTER TABLE "identity"."oauth_refresh_token" ADD CONSTRAINT "oauth_refresh_token_session_fk" FOREIGN KEY ("project_id","session_id") REFERENCES "identity"."session"("project_id","id") ON DELETE SET NULL ("session_id");
--> statement-breakpoint
ALTER TABLE "identity"."oauth_access_token" ADD CONSTRAINT "oauth_access_token_session_fk" FOREIGN KEY ("project_id","session_id") REFERENCES "identity"."session"("project_id","id") ON DELETE SET NULL ("session_id");
