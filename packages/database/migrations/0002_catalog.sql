CREATE SCHEMA "catalog";
--> statement-breakpoint
CREATE TABLE "catalog"."catalogues" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"is_composer_specific" boolean NOT NULL,
	"composer_name" text,
	"agent_id" uuid,
	CONSTRAINT "catalogues_code_unique" UNIQUE("code"),
	CONSTRAINT "catalogues_code_format" CHECK ("catalog"."catalogues"."code" ~ '^[A-Z][A-Z0-9_]*$'),
	CONSTRAINT "catalogues_composer_consistent" CHECK ("catalog"."catalogues"."is_composer_specific" or ("catalog"."catalogues"."composer_name" is null and "catalog"."catalogues"."agent_id" is null))
);
--> statement-breakpoint
CREATE TABLE "catalog"."dramatic_roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"name" text NOT NULL,
	"voice_type_id" uuid,
	"description" text,
	"position" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "dramatic_roles_id_work_id_key" UNIQUE("id","work_id"),
	CONSTRAINT "dramatic_roles_work_name_key" UNIQUE("work_id","name"),
	CONSTRAINT "dramatic_roles_name_not_blank" CHECK (btrim("catalog"."dramatic_roles"."name") <> '')
);
--> statement-breakpoint
CREATE TABLE "catalog"."genres" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"parent_id" uuid,
	CONSTRAINT "genres_code_unique" UNIQUE("code"),
	CONSTRAINT "genres_code_format" CHECK ("catalog"."genres"."code" ~ '^[A-Z][A-Z0-9_]*$')
);
--> statement-breakpoint
CREATE TABLE "catalog"."instruments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"parent_id" uuid,
	CONSTRAINT "instruments_code_unique" UNIQUE("code"),
	CONSTRAINT "instruments_code_format" CHECK ("catalog"."instruments"."code" ~ '^[A-Z][A-Z0-9_]*$')
);
--> statement-breakpoint
CREATE TABLE "catalog"."musical_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	CONSTRAINT "musical_keys_code_unique" UNIQUE("code"),
	CONSTRAINT "musical_keys_code_format" CHECK ("catalog"."musical_keys"."code" ~ '^[A-Z][A-Z0-9_]*$')
);
--> statement-breakpoint
CREATE TABLE "catalog"."musical_periods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"begin_year" smallint,
	"end_year" smallint,
	CONSTRAINT "musical_periods_code_unique" UNIQUE("code"),
	CONSTRAINT "musical_periods_code_format" CHECK ("catalog"."musical_periods"."code" ~ '^[A-Z][A-Z0-9_]*$'),
	CONSTRAINT "musical_periods_years_valid" CHECK ("catalog"."musical_periods"."begin_year" is null or "catalog"."musical_periods"."end_year" is null or "catalog"."musical_periods"."begin_year" <= "catalog"."musical_periods"."end_year")
);
--> statement-breakpoint
CREATE TABLE "catalog"."voice_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	CONSTRAINT "voice_types_code_unique" UNIQUE("code"),
	CONSTRAINT "voice_types_code_format" CHECK ("catalog"."voice_types"."code" ~ '^[A-Z][A-Z0-9_]*$')
);
--> statement-breakpoint
CREATE TABLE "catalog"."work_catalogue_numbers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"catalogue_id" uuid NOT NULL,
	"number" text NOT NULL,
	"number_sort" text NOT NULL,
	"qualifier" text,
	"is_primary" boolean DEFAULT false NOT NULL,
	CONSTRAINT "work_catalogue_numbers_work_number_key" UNIQUE NULLS NOT DISTINCT("work_id","catalogue_id","number","qualifier"),
	CONSTRAINT "work_catalogue_numbers_number_not_blank" CHECK (btrim("catalog"."work_catalogue_numbers"."number") <> '')
);
--> statement-breakpoint
CREATE TABLE "catalog"."work_credits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"credit_role_id" uuid NOT NULL,
	"credited_as" text,
	"position" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "work_credits_work_agent_role_key" UNIQUE("work_id","agent_id","credit_role_id")
);
--> statement-breakpoint
CREATE TABLE "catalog"."work_genres" (
	"work_id" uuid NOT NULL,
	"genre_id" uuid NOT NULL,
	CONSTRAINT "work_genres_pkey" PRIMARY KEY("work_id","genre_id")
);
--> statement-breakpoint
CREATE TABLE "catalog"."work_instruments" (
	"work_id" uuid NOT NULL,
	"instrument_id" uuid NOT NULL,
	"count" smallint,
	"is_solo" boolean DEFAULT false NOT NULL,
	CONSTRAINT "work_instruments_pkey" PRIMARY KEY("work_id","instrument_id","is_solo"),
	CONSTRAINT "work_instruments_count_positive" CHECK ("catalog"."work_instruments"."count" is null or "catalog"."work_instruments"."count" >= 1)
);
--> statement-breakpoint
CREATE TABLE "catalog"."work_part_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	CONSTRAINT "work_part_types_code_unique" UNIQUE("code"),
	CONSTRAINT "work_part_types_code_format" CHECK ("catalog"."work_part_types"."code" ~ '^[A-Z][A-Z0-9_]*$')
);
--> statement-breakpoint
CREATE TABLE "catalog"."work_parts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"parent_id" uuid,
	"part_type_id" uuid NOT NULL,
	"title" text,
	"number" text,
	"position" integer NOT NULL,
	"key_id" uuid,
	"typical_duration_ms" integer,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"origin" text DEFAULT 'MANUAL' NOT NULL,
	"source_id" uuid,
	"locked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_parts_id_work_id_key" UNIQUE("id","work_id"),
	CONSTRAINT "work_parts_title_or_number" CHECK ("catalog"."work_parts"."title" is not null or "catalog"."work_parts"."number" is not null),
	CONSTRAINT "work_parts_position_positive" CHECK ("catalog"."work_parts"."position" >= 1),
	CONSTRAINT "work_parts_duration_non_negative" CHECK ("catalog"."work_parts"."typical_duration_ms" is null or "catalog"."work_parts"."typical_duration_ms" >= 0),
	CONSTRAINT "work_parts_origin_valid" CHECK ("catalog"."work_parts"."origin" in ('MANUAL', 'IMPORTED'))
);
--> statement-breakpoint
CREATE TABLE "catalog"."work_titles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_id" uuid NOT NULL,
	"title" text NOT NULL,
	"locale" text,
	"title_type" text NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	CONSTRAINT "work_titles_work_title_locale_key" UNIQUE NULLS NOT DISTINCT("work_id","title","locale"),
	CONSTRAINT "work_titles_title_type_valid" CHECK ("catalog"."work_titles"."title_type" in ('ORIGINAL', 'TRANSLATION', 'POPULAR', 'SEARCH')),
	CONSTRAINT "work_titles_title_not_blank" CHECK (btrim("catalog"."work_titles"."title") <> '')
);
--> statement-breakpoint
CREATE TABLE "catalog"."work_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	CONSTRAINT "work_types_code_unique" UNIQUE("code"),
	CONSTRAINT "work_types_code_format" CHECK ("catalog"."work_types"."code" ~ '^[A-Z][A-Z0-9_]*$')
);
--> statement-breakpoint
CREATE TABLE "catalog"."works" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"work_type_id" uuid,
	"musical_period_id" uuid,
	"key_id" uuid,
	"composed_begin_year" smallint,
	"composed_begin_month" smallint,
	"composed_begin_day" smallint,
	"composed_begin_circa" boolean DEFAULT false NOT NULL,
	"composed_end_year" smallint,
	"composed_end_month" smallint,
	"composed_end_day" smallint,
	"composed_end_circa" boolean DEFAULT false NOT NULL,
	"description" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"origin" text DEFAULT 'MANUAL' NOT NULL,
	"source_id" uuid,
	"locked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "works_title_not_blank" CHECK (btrim("catalog"."works"."title") <> ''),
	CONSTRAINT "works_composed_begin_date_valid" CHECK (
      ("catalog"."works"."composed_begin_month" is null or "catalog"."works"."composed_begin_year" is not null)
      and ("catalog"."works"."composed_begin_day" is null or "catalog"."works"."composed_begin_month" is not null)
      and ("catalog"."works"."composed_begin_year" is null or "catalog"."works"."composed_begin_year" between 1 and 9999)
      and ("catalog"."works"."composed_begin_month" is null or "catalog"."works"."composed_begin_month" between 1 and 12)
      and ("catalog"."works"."composed_begin_day" is null or "catalog"."works"."composed_begin_day" between 1 and case
        when "catalog"."works"."composed_begin_month" in (4, 6, 9, 11) then 30
        when "catalog"."works"."composed_begin_month" = 2 then case
          when "catalog"."works"."composed_begin_year" % 4 = 0 and ("catalog"."works"."composed_begin_year" % 100 <> 0 or "catalog"."works"."composed_begin_year" % 400 = 0) then 29 else 28 end
        else 31 end)),
	CONSTRAINT "works_composed_end_date_valid" CHECK (
      ("catalog"."works"."composed_end_month" is null or "catalog"."works"."composed_end_year" is not null)
      and ("catalog"."works"."composed_end_day" is null or "catalog"."works"."composed_end_month" is not null)
      and ("catalog"."works"."composed_end_year" is null or "catalog"."works"."composed_end_year" between 1 and 9999)
      and ("catalog"."works"."composed_end_month" is null or "catalog"."works"."composed_end_month" between 1 and 12)
      and ("catalog"."works"."composed_end_day" is null or "catalog"."works"."composed_end_day" between 1 and case
        when "catalog"."works"."composed_end_month" in (4, 6, 9, 11) then 30
        when "catalog"."works"."composed_end_month" = 2 then case
          when "catalog"."works"."composed_end_year" % 4 = 0 and ("catalog"."works"."composed_end_year" % 100 <> 0 or "catalog"."works"."composed_end_year" % 400 = 0) then 29 else 28 end
        else 31 end)),
	CONSTRAINT "works_composed_begin_before_composed_end" CHECK (
    "catalog"."works"."composed_begin_year" is null or "catalog"."works"."composed_end_year" is null
    or ("catalog"."works"."composed_begin_year", coalesce("catalog"."works"."composed_begin_month", 1), coalesce("catalog"."works"."composed_begin_day", 1))
       <= ("catalog"."works"."composed_end_year", coalesce("catalog"."works"."composed_end_month", 12), coalesce("catalog"."works"."composed_end_day", 31))),
	CONSTRAINT "works_origin_valid" CHECK ("catalog"."works"."origin" in ('MANUAL', 'IMPORTED'))
);
--> statement-breakpoint
ALTER TABLE "catalog"."catalogues" ADD CONSTRAINT "catalogues_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "people"."agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."dramatic_roles" ADD CONSTRAINT "dramatic_roles_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "catalog"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."dramatic_roles" ADD CONSTRAINT "dramatic_roles_voice_type_id_voice_types_id_fk" FOREIGN KEY ("voice_type_id") REFERENCES "catalog"."voice_types"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."genres" ADD CONSTRAINT "genres_parent_id_genres_id_fk" FOREIGN KEY ("parent_id") REFERENCES "catalog"."genres"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."instruments" ADD CONSTRAINT "instruments_parent_id_instruments_id_fk" FOREIGN KEY ("parent_id") REFERENCES "catalog"."instruments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."work_catalogue_numbers" ADD CONSTRAINT "work_catalogue_numbers_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "catalog"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."work_catalogue_numbers" ADD CONSTRAINT "work_catalogue_numbers_catalogue_id_catalogues_id_fk" FOREIGN KEY ("catalogue_id") REFERENCES "catalog"."catalogues"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."work_credits" ADD CONSTRAINT "work_credits_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "catalog"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."work_credits" ADD CONSTRAINT "work_credits_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "people"."agents"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."work_credits" ADD CONSTRAINT "work_credits_credit_role_id_credit_roles_id_fk" FOREIGN KEY ("credit_role_id") REFERENCES "people"."credit_roles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."work_genres" ADD CONSTRAINT "work_genres_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "catalog"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."work_genres" ADD CONSTRAINT "work_genres_genre_id_genres_id_fk" FOREIGN KEY ("genre_id") REFERENCES "catalog"."genres"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."work_instruments" ADD CONSTRAINT "work_instruments_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "catalog"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."work_instruments" ADD CONSTRAINT "work_instruments_instrument_id_instruments_id_fk" FOREIGN KEY ("instrument_id") REFERENCES "catalog"."instruments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."work_parts" ADD CONSTRAINT "work_parts_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "catalog"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."work_parts" ADD CONSTRAINT "work_parts_part_type_id_work_part_types_id_fk" FOREIGN KEY ("part_type_id") REFERENCES "catalog"."work_part_types"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."work_parts" ADD CONSTRAINT "work_parts_key_id_musical_keys_id_fk" FOREIGN KEY ("key_id") REFERENCES "catalog"."musical_keys"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."work_parts" ADD CONSTRAINT "work_parts_source_id_metadata_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "metadata"."metadata_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."work_parts" ADD CONSTRAINT "work_parts_parent_same_work_fk" FOREIGN KEY ("parent_id","work_id") REFERENCES "catalog"."work_parts"("id","work_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."work_titles" ADD CONSTRAINT "work_titles_work_id_works_id_fk" FOREIGN KEY ("work_id") REFERENCES "catalog"."works"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."works" ADD CONSTRAINT "works_work_type_id_work_types_id_fk" FOREIGN KEY ("work_type_id") REFERENCES "catalog"."work_types"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."works" ADD CONSTRAINT "works_musical_period_id_musical_periods_id_fk" FOREIGN KEY ("musical_period_id") REFERENCES "catalog"."musical_periods"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."works" ADD CONSTRAINT "works_key_id_musical_keys_id_fk" FOREIGN KEY ("key_id") REFERENCES "catalog"."musical_keys"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog"."works" ADD CONSTRAINT "works_source_id_metadata_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "metadata"."metadata_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "work_catalogue_numbers_one_primary_per_work" ON "catalog"."work_catalogue_numbers" USING btree ("work_id") WHERE "catalog"."work_catalogue_numbers"."is_primary";--> statement-breakpoint
CREATE INDEX "work_catalogue_numbers_lookup_idx" ON "catalog"."work_catalogue_numbers" USING btree ("catalogue_id","number_sort");--> statement-breakpoint
CREATE INDEX "work_credits_agent_id_idx" ON "catalog"."work_credits" USING btree ("agent_id");--> statement-breakpoint
CREATE INDEX "work_parts_parent_id_idx" ON "catalog"."work_parts" USING btree ("parent_id");--> statement-breakpoint
CREATE INDEX "work_parts_title_trgm_idx" ON "catalog"."work_parts" USING gin (public.f_unaccent(lower("title")) public.gin_trgm_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "work_titles_one_primary_per_locale" ON "catalog"."work_titles" USING btree ("work_id",coalesce("locale", '')) WHERE "catalog"."work_titles"."is_primary";--> statement-breakpoint
CREATE INDEX "work_titles_title_trgm_idx" ON "catalog"."work_titles" USING gin (public.f_unaccent(lower("title")) public.gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "works_title_trgm_idx" ON "catalog"."works" USING gin (public.f_unaccent(lower("title")) public.gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "agent_aliases_alias_trgm_idx" ON "people"."agent_aliases" USING gin (public.f_unaccent(lower("alias")) public.gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "agents_name_trgm_idx" ON "people"."agents" USING gin (public.f_unaccent(lower("name")) public.gin_trgm_ops);