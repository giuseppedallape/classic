CREATE SCHEMA "system";
--> statement-breakpoint
CREATE TABLE "metadata"."agent_identifiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"url" text,
	"retrieved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_identifiers_source_external_key" UNIQUE("source_id","external_id"),
	CONSTRAINT "agent_identifiers_entity_source_key" UNIQUE("agent_id","source_id"),
	CONSTRAINT "agent_identifiers_external_id_not_blank" CHECK (btrim("metadata"."agent_identifiers"."external_id") <> '')
);
--> statement-breakpoint
CREATE TABLE "metadata"."label_identifiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"label_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"url" text,
	"retrieved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "label_identifiers_source_external_key" UNIQUE("source_id","external_id"),
	CONSTRAINT "label_identifiers_entity_source_key" UNIQUE("label_id","source_id"),
	CONSTRAINT "label_identifiers_external_id_not_blank" CHECK (btrim("metadata"."label_identifiers"."external_id") <> '')
);
--> statement-breakpoint
CREATE TABLE "metadata"."recording_identifiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recording_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"url" text,
	"retrieved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recording_identifiers_source_external_key" UNIQUE("source_id","external_id"),
	CONSTRAINT "recording_identifiers_entity_source_key" UNIQUE("recording_id","source_id"),
	CONSTRAINT "recording_identifiers_external_id_not_blank" CHECK (btrim("metadata"."recording_identifiers"."external_id") <> '')
);
--> statement-breakpoint
CREATE TABLE "metadata"."release_group_identifiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"release_group_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"url" text,
	"retrieved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "release_group_identifiers_source_external_key" UNIQUE("source_id","external_id"),
	CONSTRAINT "release_group_identifiers_entity_source_key" UNIQUE("release_group_id","source_id"),
	CONSTRAINT "release_group_identifiers_external_id_not_blank" CHECK (btrim("metadata"."release_group_identifiers"."external_id") <> '')
);
--> statement-breakpoint
CREATE TABLE "metadata"."release_identifiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"release_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"url" text,
	"retrieved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "release_identifiers_source_external_key" UNIQUE("source_id","external_id"),
	CONSTRAINT "release_identifiers_entity_source_key" UNIQUE("release_id","source_id"),
	CONSTRAINT "release_identifiers_external_id_not_blank" CHECK (btrim("metadata"."release_identifiers"."external_id") <> '')
);
--> statement-breakpoint
CREATE TABLE "metadata"."work_identifiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"source_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"url" text,
	"retrieved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_identifiers_source_external_key" UNIQUE("source_id","external_id"),
	CONSTRAINT "work_identifiers_entity_source_key" UNIQUE("work_id","source_id"),
	CONSTRAINT "work_identifiers_external_id_not_blank" CHECK (btrim("metadata"."work_identifiers"."external_id") <> '')
);
--> statement-breakpoint
CREATE TABLE "system"."import_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"parent_item_id" uuid,
	"entity_type" text NOT NULL,
	"raw_payload" jsonb,
	"proposed_payload" jsonb NOT NULL,
	"matched_entity_id" uuid,
	"match_score" numeric(4, 3),
	"match_details" jsonb,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"decided_at" timestamp with time zone,
	"applied_entity_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "import_items_id_job_id_key" UNIQUE("id","job_id"),
	CONSTRAINT "import_items_entity_type_valid" CHECK ("system"."import_items"."entity_type" in ('RELEASE_GROUP', 'RELEASE', 'RELEASE_MEDIUM', 'RELEASE_TRACK', 'LABEL', 'PERFORMANCE', 'RECORDING', 'WORK', 'WORK_PART', 'AGENT', 'FILE_TRACK_LINK')),
	CONSTRAINT "import_items_status_valid" CHECK ("system"."import_items"."status" in ('PENDING', 'ACCEPTED', 'REJECTED', 'SKIPPED', 'APPLIED')),
	CONSTRAINT "import_items_match_score_range" CHECK ("system"."import_items"."match_score" is null or "system"."import_items"."match_score" between 0 and 1),
	CONSTRAINT "import_items_decided_has_timestamp" CHECK ("system"."import_items"."status" = 'PENDING' or "system"."import_items"."decided_at" is not null),
	CONSTRAINT "import_items_applied_has_entity" CHECK ("system"."import_items"."status" <> 'APPLIED' or "system"."import_items"."applied_entity_id" is not null)
);
--> statement-breakpoint
CREATE TABLE "system"."jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_type" text NOT NULL,
	"source_id" uuid,
	"status" text DEFAULT 'PENDING' NOT NULL,
	"params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 3 NOT NULL,
	"run_after" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jobs_job_type_valid" CHECK ("system"."jobs"."job_type" in ('RELEASE_IMPORT', 'FILE_SCAN', 'FILE_MATCH', 'LOCATION_VERIFY')),
	CONSTRAINT "jobs_status_valid" CHECK ("system"."jobs"."status" in ('PENDING', 'RUNNING', 'AWAITING_REVIEW', 'COMPLETED', 'FAILED', 'CANCELLED')),
	CONSTRAINT "jobs_attempts_valid" CHECK ("system"."jobs"."attempts" >= 0 and "system"."jobs"."max_attempts" >= 1 and "system"."jobs"."attempts" <= "system"."jobs"."max_attempts"),
	CONSTRAINT "jobs_running_is_locked" CHECK ("system"."jobs"."status" <> 'RUNNING' or "system"."jobs"."locked_at" is not null)
);
--> statement-breakpoint
ALTER TABLE "metadata"."agent_identifiers" ADD CONSTRAINT "agent_identifiers_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "people"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metadata"."agent_identifiers" ADD CONSTRAINT "agent_identifiers_source_id_metadata_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "metadata"."metadata_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metadata"."label_identifiers" ADD CONSTRAINT "label_identifiers_label_id_labels_id_fk" FOREIGN KEY ("label_id") REFERENCES "discography"."labels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metadata"."label_identifiers" ADD CONSTRAINT "label_identifiers_source_id_metadata_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "metadata"."metadata_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metadata"."recording_identifiers" ADD CONSTRAINT "recording_identifiers_recording_id_recordings_id_fk" FOREIGN KEY ("recording_id") REFERENCES "discography"."recordings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metadata"."recording_identifiers" ADD CONSTRAINT "recording_identifiers_source_id_metadata_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "metadata"."metadata_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metadata"."release_group_identifiers" ADD CONSTRAINT "release_group_identifiers_release_group_id_release_groups_id_fk" FOREIGN KEY ("release_group_id") REFERENCES "discography"."release_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metadata"."release_group_identifiers" ADD CONSTRAINT "release_group_identifiers_source_id_metadata_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "metadata"."metadata_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metadata"."release_identifiers" ADD CONSTRAINT "release_identifiers_release_id_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "discography"."releases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metadata"."release_identifiers" ADD CONSTRAINT "release_identifiers_source_id_metadata_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "metadata"."metadata_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metadata"."work_identifiers" ADD CONSTRAINT "work_identifiers_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "catalog"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "metadata"."work_identifiers" ADD CONSTRAINT "work_identifiers_source_id_metadata_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "metadata"."metadata_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "system"."import_items" ADD CONSTRAINT "import_items_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "system"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "system"."import_items" ADD CONSTRAINT "import_items_parent_same_job_fk" FOREIGN KEY ("parent_item_id","job_id") REFERENCES "system"."import_items"("id","job_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "system"."jobs" ADD CONSTRAINT "jobs_source_id_metadata_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "metadata"."metadata_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_items_job_status_idx" ON "system"."import_items" USING btree ("job_id","status");--> statement-breakpoint
CREATE INDEX "import_items_parent_item_id_idx" ON "system"."import_items" USING btree ("parent_item_id");--> statement-breakpoint
CREATE INDEX "jobs_queue_idx" ON "system"."jobs" USING btree ("status","run_after");