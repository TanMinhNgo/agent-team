ALTER TABLE "projects" ADD COLUMN "github" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "pr_number" integer;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "pr_url" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "pr_state" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "pr_sha" text;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "pr_review_run" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "pr_error" text;