ALTER TABLE "runs" ALTER COLUMN "task_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "runs" ADD COLUMN "resume_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "candidate_sha" text;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "runs_execution_status_idx" ON "runs" USING btree ("status","project_id");--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "valid_run_scope" CHECK (("runs"."kind" = 'lead' AND "runs"."task_id" IS NULL AND "runs"."project_id" IS NOT NULL)
    OR ("runs"."kind" <> 'lead' AND "runs"."task_id" IS NOT NULL));