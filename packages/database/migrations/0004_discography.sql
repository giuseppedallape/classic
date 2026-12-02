CREATE SCHEMA "discography";
--> statement-breakpoint
CREATE TABLE "discography"."labels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"sort_name" text NOT NULL,
	"origin" text DEFAULT 'MANUAL' NOT NULL,
	"source_id" uuid,
	"locked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "labels_name_not_blank" CHECK (btrim("discography"."labels"."name") <> ''),
	CONSTRAINT "labels_origin_valid" CHECK ("discography"."labels"."origin" in ('MANUAL', 'IMPORTED'))
);
--> statement-breakpoint
CREATE TABLE "discography"."performance_cast" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"performance_id" uuid NOT NULL,
	"work_id" uuid NOT NULL,
	"dramatic_role_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"credited_as" text,
	"position" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "performance_cast_unique_key" UNIQUE("performance_id","dramatic_role_id","agent_id")
);
--> statement-breakpoint
CREATE TABLE "discography"."performance_credits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"performance_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"credit_role_id" uuid NOT NULL,
	"instrument_id" uuid,
	"credited_as" text,
	"position" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "performance_credits_unique_key" UNIQUE NULLS NOT DISTINCT("performance_id","agent_id","credit_role_id","instrument_id")
);
--> statement-breakpoint
CREATE TABLE "discography"."performances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"performance_type" text DEFAULT 'UNKNOWN' NOT NULL,
	"date_begin_year" smallint,
	"date_begin_month" smallint,
	"date_begin_day" smallint,
	"date_begin_circa" boolean DEFAULT false NOT NULL,
	"date_end_year" smallint,
	"date_end_month" smallint,
	"date_end_day" smallint,
	"date_end_circa" boolean DEFAULT false NOT NULL,
	"venue" text,
	"notes" text,
	"origin" text DEFAULT 'MANUAL' NOT NULL,
	"source_id" uuid,
	"locked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "performances_id_work_id_key" UNIQUE("id","work_id"),
	CONSTRAINT "performances_performance_type_valid" CHECK ("discography"."performances"."performance_type" in ('STUDIO', 'LIVE', 'BROADCAST', 'REHEARSAL', 'UNKNOWN')),
	CONSTRAINT "performances_date_begin_date_valid" CHECK (
      ("discography"."performances"."date_begin_month" is null or "discography"."performances"."date_begin_year" is not null)
      and ("discography"."performances"."date_begin_day" is null or "discography"."performances"."date_begin_month" is not null)
      and ("discography"."performances"."date_begin_year" is null or "discography"."performances"."date_begin_year" between 1 and 9999)
      and ("discography"."performances"."date_begin_month" is null or "discography"."performances"."date_begin_month" between 1 and 12)
      and ("discography"."performances"."date_begin_day" is null or "discography"."performances"."date_begin_day" between 1 and case
        when "discography"."performances"."date_begin_month" in (4, 6, 9, 11) then 30
        when "discography"."performances"."date_begin_month" = 2 then case
          when "discography"."performances"."date_begin_year" % 4 = 0 and ("discography"."performances"."date_begin_year" % 100 <> 0 or "discography"."performances"."date_begin_year" % 400 = 0) then 29 else 28 end
        else 31 end)),
	CONSTRAINT "performances_date_end_date_valid" CHECK (
      ("discography"."performances"."date_end_month" is null or "discography"."performances"."date_end_year" is not null)
      and ("discography"."performances"."date_end_day" is null or "discography"."performances"."date_end_month" is not null)
      and ("discography"."performances"."date_end_year" is null or "discography"."performances"."date_end_year" between 1 and 9999)
      and ("discography"."performances"."date_end_month" is null or "discography"."performances"."date_end_month" between 1 and 12)
      and ("discography"."performances"."date_end_day" is null or "discography"."performances"."date_end_day" between 1 and case
        when "discography"."performances"."date_end_month" in (4, 6, 9, 11) then 30
        when "discography"."performances"."date_end_month" = 2 then case
          when "discography"."performances"."date_end_year" % 4 = 0 and ("discography"."performances"."date_end_year" % 100 <> 0 or "discography"."performances"."date_end_year" % 400 = 0) then 29 else 28 end
        else 31 end)),
	CONSTRAINT "performances_date_begin_before_date_end" CHECK (
    "discography"."performances"."date_begin_year" is null or "discography"."performances"."date_end_year" is null
    or ("discography"."performances"."date_begin_year", coalesce("discography"."performances"."date_begin_month", 1), coalesce("discography"."performances"."date_begin_day", 1))
       <= ("discography"."performances"."date_end_year", coalesce("discography"."performances"."date_end_month", 12), coalesce("discography"."performances"."date_end_day", 31))),
	CONSTRAINT "performances_origin_valid" CHECK ("discography"."performances"."origin" in ('MANUAL', 'IMPORTED'))
);
--> statement-breakpoint
CREATE TABLE "discography"."recording_credits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recording_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"credit_role_id" uuid NOT NULL,
	"instrument_id" uuid,
	"credited_as" text,
	"position" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "recording_credits_unique_key" UNIQUE NULLS NOT DISTINCT("recording_id","agent_id","credit_role_id","instrument_id")
);
--> statement-breakpoint
CREATE TABLE "discography"."recording_works" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recording_id" uuid NOT NULL,
	"work_id" uuid NOT NULL,
	"work_part_id" uuid,
	"position" integer DEFAULT 1 NOT NULL,
	"is_partial" boolean DEFAULT false NOT NULL,
	CONSTRAINT "recording_works_unique_key" UNIQUE NULLS NOT DISTINCT("recording_id","work_id","work_part_id")
);
--> statement-breakpoint
CREATE TABLE "discography"."recordings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"performance_id" uuid,
	"title" text NOT NULL,
	"duration_ms" integer,
	"notes" text,
	"origin" text DEFAULT 'MANUAL' NOT NULL,
	"source_id" uuid,
	"locked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recordings_title_not_blank" CHECK (btrim("discography"."recordings"."title") <> ''),
	CONSTRAINT "recordings_duration_non_negative" CHECK ("discography"."recordings"."duration_ms" is null or "discography"."recordings"."duration_ms" >= 0),
	CONSTRAINT "recordings_origin_valid" CHECK ("discography"."recordings"."origin" in ('MANUAL', 'IMPORTED'))
);
--> statement-breakpoint
CREATE TABLE "discography"."release_credits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"release_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"credit_role_id" uuid NOT NULL,
	"credited_as" text,
	"position" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "release_credits_unique_key" UNIQUE("release_id","agent_id","credit_role_id")
);
--> statement-breakpoint
CREATE TABLE "discography"."release_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"display_artist" text,
	"origin" text DEFAULT 'MANUAL' NOT NULL,
	"source_id" uuid,
	"locked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "release_groups_title_not_blank" CHECK (btrim("discography"."release_groups"."title") <> ''),
	CONSTRAINT "release_groups_origin_valid" CHECK ("discography"."release_groups"."origin" in ('MANUAL', 'IMPORTED'))
);
--> statement-breakpoint
CREATE TABLE "discography"."release_labels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"release_id" uuid NOT NULL,
	"label_id" uuid,
	"catalog_number" text,
	"position" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "release_labels_unique_key" UNIQUE NULLS NOT DISTINCT("release_id","label_id","catalog_number"),
	CONSTRAINT "release_labels_label_or_catalog_number" CHECK ("discography"."release_labels"."label_id" is not null or "discography"."release_labels"."catalog_number" is not null)
);
--> statement-breakpoint
CREATE TABLE "discography"."release_media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"release_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"format" text NOT NULL,
	"title" text,
	CONSTRAINT "release_media_release_position_key" UNIQUE("release_id","position"),
	CONSTRAINT "release_media_format_valid" CHECK ("discography"."release_media"."format" in ('CD', 'SACD', 'LP', 'CASSETTE', 'DIGITAL', 'BLU_RAY_AUDIO', 'OTHER')),
	CONSTRAINT "release_media_position_positive" CHECK ("discography"."release_media"."position" >= 1)
);
--> statement-breakpoint
CREATE TABLE "discography"."release_track_works" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"release_track_id" uuid NOT NULL,
	"work_id" uuid NOT NULL,
	"work_part_id" uuid,
	"position" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "release_track_works_unique_key" UNIQUE NULLS NOT DISTINCT("release_track_id","work_id","work_part_id")
);
--> statement-breakpoint
CREATE TABLE "discography"."release_tracks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"release_medium_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"number" text,
	"title" text,
	"duration_ms" integer,
	"recording_id" uuid,
	CONSTRAINT "release_tracks_medium_position_key" UNIQUE("release_medium_id","position"),
	CONSTRAINT "release_tracks_position_positive" CHECK ("discography"."release_tracks"."position" >= 1),
	CONSTRAINT "release_tracks_duration_non_negative" CHECK ("discography"."release_tracks"."duration_ms" is null or "discography"."release_tracks"."duration_ms" >= 0)
);
--> statement-breakpoint
CREATE TABLE "discography"."releases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"release_group_id" uuid,
	"title" text NOT NULL,
	"display_artist" text,
	"release_year" smallint,
	"release_month" smallint,
	"release_day" smallint,
	"release_circa" boolean DEFAULT false NOT NULL,
	"country" text,
	"barcode" text,
	"packaging" text,
	"status" text DEFAULT 'OFFICIAL' NOT NULL,
	"notes" text,
	"origin" text DEFAULT 'MANUAL' NOT NULL,
	"source_id" uuid,
	"locked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "releases_title_not_blank" CHECK (btrim("discography"."releases"."title") <> ''),
	CONSTRAINT "releases_country_format" CHECK ("discography"."releases"."country" is null or "discography"."releases"."country" ~ '^[A-Z]{2}$'),
	CONSTRAINT "releases_status_valid" CHECK ("discography"."releases"."status" in ('OFFICIAL', 'PROMOTION', 'BOOTLEG', 'PSEUDO')),
	CONSTRAINT "releases_release_date_valid" CHECK (
      ("discography"."releases"."release_month" is null or "discography"."releases"."release_year" is not null)
      and ("discography"."releases"."release_day" is null or "discography"."releases"."release_month" is not null)
      and ("discography"."releases"."release_year" is null or "discography"."releases"."release_year" between 1 and 9999)
      and ("discography"."releases"."release_month" is null or "discography"."releases"."release_month" between 1 and 12)
      and ("discography"."releases"."release_day" is null or "discography"."releases"."release_day" between 1 and case
        when "discography"."releases"."release_month" in (4, 6, 9, 11) then 30
        when "discography"."releases"."release_month" = 2 then case
          when "discography"."releases"."release_year" % 4 = 0 and ("discography"."releases"."release_year" % 100 <> 0 or "discography"."releases"."release_year" % 400 = 0) then 29 else 28 end
        else 31 end)),
	CONSTRAINT "releases_origin_valid" CHECK ("discography"."releases"."origin" in ('MANUAL', 'IMPORTED'))
);
--> statement-breakpoint
ALTER TABLE "discography"."labels" ADD CONSTRAINT "labels_source_id_metadata_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "metadata"."metadata_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."performance_cast" ADD CONSTRAINT "performance_cast_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "people"."agents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."performance_cast" ADD CONSTRAINT "performance_cast_performance_fk" FOREIGN KEY ("performance_id","work_id") REFERENCES "discography"."performances"("id","work_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."performance_cast" ADD CONSTRAINT "performance_cast_role_same_work_fk" FOREIGN KEY ("dramatic_role_id","work_id") REFERENCES "catalog"."dramatic_roles"("id","work_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."performance_credits" ADD CONSTRAINT "performance_credits_performance_id_performances_id_fk" FOREIGN KEY ("performance_id") REFERENCES "discography"."performances"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."performance_credits" ADD CONSTRAINT "performance_credits_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "people"."agents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."performance_credits" ADD CONSTRAINT "performance_credits_credit_role_id_credit_roles_id_fk" FOREIGN KEY ("credit_role_id") REFERENCES "people"."credit_roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."performance_credits" ADD CONSTRAINT "performance_credits_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "catalog"."instruments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."performances" ADD CONSTRAINT "performances_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "catalog"."works"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."performances" ADD CONSTRAINT "performances_source_id_metadata_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "metadata"."metadata_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."recording_credits" ADD CONSTRAINT "recording_credits_recording_id_recordings_id_fk" FOREIGN KEY ("recording_id") REFERENCES "discography"."recordings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."recording_credits" ADD CONSTRAINT "recording_credits_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "people"."agents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."recording_credits" ADD CONSTRAINT "recording_credits_credit_role_id_credit_roles_id_fk" FOREIGN KEY ("credit_role_id") REFERENCES "people"."credit_roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."recording_credits" ADD CONSTRAINT "recording_credits_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "catalog"."instruments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."recording_works" ADD CONSTRAINT "recording_works_recording_id_recordings_id_fk" FOREIGN KEY ("recording_id") REFERENCES "discography"."recordings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."recording_works" ADD CONSTRAINT "recording_works_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "catalog"."works"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."recording_works" ADD CONSTRAINT "recording_works_part_same_work_fk" FOREIGN KEY ("work_part_id","work_id") REFERENCES "catalog"."work_parts"("id","work_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."recordings" ADD CONSTRAINT "recordings_performance_id_performances_id_fk" FOREIGN KEY ("performance_id") REFERENCES "discography"."performances"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."recordings" ADD CONSTRAINT "recordings_source_id_metadata_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "metadata"."metadata_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."release_credits" ADD CONSTRAINT "release_credits_release_id_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "discography"."releases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."release_credits" ADD CONSTRAINT "release_credits_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "people"."agents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."release_credits" ADD CONSTRAINT "release_credits_credit_role_id_credit_roles_id_fk" FOREIGN KEY ("credit_role_id") REFERENCES "people"."credit_roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."release_groups" ADD CONSTRAINT "release_groups_source_id_metadata_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "metadata"."metadata_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."release_labels" ADD CONSTRAINT "release_labels_release_id_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "discography"."releases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."release_labels" ADD CONSTRAINT "release_labels_label_id_labels_id_fk" FOREIGN KEY ("label_id") REFERENCES "discography"."labels"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."release_media" ADD CONSTRAINT "release_media_release_id_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "discography"."releases"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."release_track_works" ADD CONSTRAINT "release_track_works_release_track_id_release_tracks_id_fk" FOREIGN KEY ("release_track_id") REFERENCES "discography"."release_tracks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."release_track_works" ADD CONSTRAINT "release_track_works_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "catalog"."works"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."release_track_works" ADD CONSTRAINT "release_track_works_part_same_work_fk" FOREIGN KEY ("work_part_id","work_id") REFERENCES "catalog"."work_parts"("id","work_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."release_tracks" ADD CONSTRAINT "release_tracks_release_medium_id_release_media_id_fk" FOREIGN KEY ("release_medium_id") REFERENCES "discography"."release_media"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."release_tracks" ADD CONSTRAINT "release_tracks_recording_id_recordings_id_fk" FOREIGN KEY ("recording_id") REFERENCES "discography"."recordings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."releases" ADD CONSTRAINT "releases_release_group_id_release_groups_id_fk" FOREIGN KEY ("release_group_id") REFERENCES "discography"."release_groups"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discography"."releases" ADD CONSTRAINT "releases_source_id_metadata_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "metadata"."metadata_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "labels_name_trgm_idx" ON "discography"."labels" USING gin (public.f_unaccent(lower("name")) public.gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "performance_cast_agent_id_idx" ON "discography"."performance_cast" USING btree ("agent_id");--> statement-breakpoint
CREATE INDEX "performance_credits_agent_id_idx" ON "discography"."performance_credits" USING btree ("agent_id");--> statement-breakpoint
CREATE INDEX "performances_work_id_idx" ON "discography"."performances" USING btree ("work_id");--> statement-breakpoint
CREATE INDEX "recording_credits_agent_id_idx" ON "discography"."recording_credits" USING btree ("agent_id");--> statement-breakpoint
CREATE INDEX "recording_works_work_id_idx" ON "discography"."recording_works" USING btree ("work_id");--> statement-breakpoint
CREATE INDEX "recording_works_work_part_id_idx" ON "discography"."recording_works" USING btree ("work_part_id");--> statement-breakpoint
CREATE INDEX "recordings_performance_id_idx" ON "discography"."recordings" USING btree ("performance_id");--> statement-breakpoint
CREATE INDEX "recordings_title_trgm_idx" ON "discography"."recordings" USING gin (public.f_unaccent(lower("title")) public.gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "release_credits_agent_id_idx" ON "discography"."release_credits" USING btree ("agent_id");--> statement-breakpoint
CREATE INDEX "release_labels_label_id_idx" ON "discography"."release_labels" USING btree ("label_id");--> statement-breakpoint
CREATE INDEX "release_labels_catalog_number_idx" ON "discography"."release_labels" USING btree ("catalog_number");--> statement-breakpoint
CREATE INDEX "release_track_works_work_id_idx" ON "discography"."release_track_works" USING btree ("work_id");--> statement-breakpoint
CREATE INDEX "release_tracks_recording_id_idx" ON "discography"."release_tracks" USING btree ("recording_id");--> statement-breakpoint
CREATE INDEX "releases_release_group_id_idx" ON "discography"."releases" USING btree ("release_group_id");--> statement-breakpoint
CREATE INDEX "releases_barcode_idx" ON "discography"."releases" USING btree ("barcode");--> statement-breakpoint
CREATE INDEX "releases_title_trgm_idx" ON "discography"."releases" USING gin (public.f_unaccent(lower("title")) public.gin_trgm_ops);