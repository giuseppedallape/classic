CREATE SCHEMA "library";
--> statement-breakpoint
CREATE SCHEMA "storage";
--> statement-breakpoint
CREATE TABLE "library"."file_analysis" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"media_file_id" uuid NOT NULL,
	"analyzer" text NOT NULL,
	"analyzer_version" text NOT NULL,
	"result" jsonb NOT NULL,
	"analyzed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "file_analysis_file_analyzer_version_key" UNIQUE("media_file_id","analyzer","analyzer_version")
);
--> statement-breakpoint
CREATE TABLE "library"."file_track_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"media_file_id" uuid NOT NULL,
	"release_track_id" uuid NOT NULL,
	"start_ms" integer,
	"end_ms" integer,
	"confirmed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "file_track_links_file_track_key" UNIQUE("media_file_id","release_track_id"),
	CONSTRAINT "file_track_links_offsets_valid" CHECK (("library"."file_track_links"."start_ms" is null and "library"."file_track_links"."end_ms" is null)
        or ("library"."file_track_links"."start_ms" is not null and "library"."file_track_links"."start_ms" >= 0
            and ("library"."file_track_links"."end_ms" is null or "library"."file_track_links"."end_ms" > "library"."file_track_links"."start_ms")))
);
--> statement-breakpoint
CREATE TABLE "library"."library_releases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"release_id" uuid NOT NULL,
	"ownership_type" text NOT NULL,
	"acquired_on" date,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "library_releases_release_id_key" UNIQUE("release_id"),
	CONSTRAINT "library_releases_ownership_type_valid" CHECK ("library"."library_releases"."ownership_type" in ('PHYSICAL', 'DIGITAL_PURCHASE', 'RIP', 'OTHER'))
);
--> statement-breakpoint
CREATE TABLE "library"."media_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sha256" text NOT NULL,
	"audio_hash" text,
	"size_bytes" bigint NOT NULL,
	"original_filename" text,
	"container" text,
	"codec" text,
	"duration_ms" integer,
	"bitrate" integer,
	"sample_rate" integer,
	"bit_depth" smallint,
	"channels" smallint,
	"embedded_tags" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"import_status" text DEFAULT 'DISCOVERED' NOT NULL,
	"status_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_files_sha256_key" UNIQUE("sha256"),
	CONSTRAINT "media_files_sha256_format" CHECK ("library"."media_files"."sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "media_files_audio_hash_format" CHECK ("library"."media_files"."audio_hash" is null or "library"."media_files"."audio_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "media_files_import_status_valid" CHECK ("library"."media_files"."import_status" in ('DISCOVERED', 'ANALYZED', 'UNMATCHED', 'PROPOSED', 'LINKED', 'ERROR')),
	CONSTRAINT "media_files_size_non_negative" CHECK ("library"."media_files"."size_bytes" >= 0),
	CONSTRAINT "media_files_technical_values_valid" CHECK (("library"."media_files"."duration_ms" is null or "library"."media_files"."duration_ms" >= 0)
        and ("library"."media_files"."bitrate" is null or "library"."media_files"."bitrate" >= 0)
        and ("library"."media_files"."sample_rate" is null or "library"."media_files"."sample_rate" > 0)
        and ("library"."media_files"."bit_depth" is null or "library"."media_files"."bit_depth" > 0)
        and ("library"."media_files"."channels" is null or "library"."media_files"."channels" > 0))
);
--> statement-breakpoint
CREATE TABLE "storage"."file_locations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"media_file_id" uuid NOT NULL,
	"storage_location_id" uuid NOT NULL,
	"object_key" text NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'UNVERIFIED' NOT NULL,
	"last_verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "file_locations_location_key_key" UNIQUE("storage_location_id","object_key"),
	CONSTRAINT "file_locations_status_valid" CHECK ("storage"."file_locations"."status" in ('UNVERIFIED', 'OK', 'MISSING', 'CORRUPT')),
	CONSTRAINT "file_locations_object_key_relative" CHECK (btrim("storage"."file_locations"."object_key") <> '' and left("storage"."file_locations"."object_key", 1) <> '/'
        and "storage"."file_locations"."object_key" !~ '(^|/)\.\.(/|$)')
);
--> statement-breakpoint
CREATE TABLE "storage"."storage_locations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"storage_type" text NOT NULL,
	"configuration" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "storage_locations_name_key" UNIQUE("name"),
	CONSTRAINT "storage_locations_storage_type_valid" CHECK ("storage"."storage_locations"."storage_type" in ('LOCAL_FILESYSTEM', 'S3_COMPATIBLE')),
	CONSTRAINT "storage_locations_no_secrets" CHECK ("storage"."storage_locations"."configuration"::text !~* '"[^"]*(secret|passw|access_?key|api_?key|private_?key|token|credential)[^"]*"\s*:')
);
--> statement-breakpoint
ALTER TABLE "library"."file_analysis" ADD CONSTRAINT "file_analysis_media_file_id_media_files_id_fk" FOREIGN KEY ("media_file_id") REFERENCES "library"."media_files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library"."file_track_links" ADD CONSTRAINT "file_track_links_media_file_id_media_files_id_fk" FOREIGN KEY ("media_file_id") REFERENCES "library"."media_files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library"."file_track_links" ADD CONSTRAINT "file_track_links_release_track_id_release_tracks_id_fk" FOREIGN KEY ("release_track_id") REFERENCES "discography"."release_tracks"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library"."library_releases" ADD CONSTRAINT "library_releases_release_id_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "discography"."releases"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storage"."file_locations" ADD CONSTRAINT "file_locations_media_file_id_media_files_id_fk" FOREIGN KEY ("media_file_id") REFERENCES "library"."media_files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "storage"."file_locations" ADD CONSTRAINT "file_locations_storage_location_id_storage_locations_id_fk" FOREIGN KEY ("storage_location_id") REFERENCES "storage"."storage_locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "file_track_links_release_track_id_idx" ON "library"."file_track_links" USING btree ("release_track_id");--> statement-breakpoint
CREATE INDEX "media_files_audio_hash_idx" ON "library"."media_files" USING btree ("audio_hash");--> statement-breakpoint
CREATE INDEX "media_files_import_status_idx" ON "library"."media_files" USING btree ("import_status");--> statement-breakpoint
CREATE UNIQUE INDEX "file_locations_one_primary_per_file" ON "storage"."file_locations" USING btree ("media_file_id") WHERE "storage"."file_locations"."is_primary";--> statement-breakpoint
CREATE INDEX "file_locations_media_file_id_idx" ON "storage"."file_locations" USING btree ("media_file_id");