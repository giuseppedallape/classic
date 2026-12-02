CREATE SCHEMA "metadata";
--> statement-breakpoint
CREATE SCHEMA "people";
--> statement-breakpoint
CREATE TABLE "metadata"."metadata_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"base_url" text,
	CONSTRAINT "metadata_sources_code_unique" UNIQUE("code"),
	CONSTRAINT "metadata_sources_code_format" CHECK ("metadata"."metadata_sources"."code" ~ '^[A-Z][A-Z0-9_]*$')
);
--> statement-breakpoint
CREATE TABLE "people"."agent_aliases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent_id" uuid NOT NULL,
	"alias" text NOT NULL,
	"sort_name" text,
	"locale" text,
	"alias_type" text NOT NULL,
	CONSTRAINT "agent_aliases_agent_alias_locale_key" UNIQUE NULLS NOT DISTINCT("agent_id","alias","locale"),
	CONSTRAINT "agent_aliases_alias_type_valid" CHECK ("people"."agent_aliases"."alias_type" in ('LEGAL', 'TRANSLITERATION', 'SPELLING', 'SEARCH')),
	CONSTRAINT "agent_aliases_alias_not_blank" CHECK (btrim("people"."agent_aliases"."alias") <> '')
);
--> statement-breakpoint
CREATE TABLE "people"."agents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent_kind" text NOT NULL,
	"name" text NOT NULL,
	"sort_name" text NOT NULL,
	"disambiguation" text,
	"origin" text DEFAULT 'MANUAL' NOT NULL,
	"source_id" uuid,
	"locked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agents_id_agent_kind_key" UNIQUE("id","agent_kind"),
	CONSTRAINT "agents_agent_kind_valid" CHECK ("people"."agents"."agent_kind" in ('PERSON', 'ENSEMBLE', 'ORGANIZATION')),
	CONSTRAINT "agents_name_not_blank" CHECK (btrim("people"."agents"."name") <> ''),
	CONSTRAINT "agents_origin_valid" CHECK ("people"."agents"."origin" in ('MANUAL', 'IMPORTED'))
);
--> statement-breakpoint
CREATE TABLE "people"."credit_roles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"applies_to_work" boolean DEFAULT false NOT NULL,
	"applies_to_performance" boolean DEFAULT false NOT NULL,
	"applies_to_release" boolean DEFAULT false NOT NULL,
	CONSTRAINT "credit_roles_code_unique" UNIQUE("code"),
	CONSTRAINT "credit_roles_code_format" CHECK ("people"."credit_roles"."code" ~ '^[A-Z][A-Z0-9_]*$'),
	CONSTRAINT "credit_roles_applies_somewhere" CHECK ("people"."credit_roles"."applies_to_work" or "people"."credit_roles"."applies_to_performance" or "people"."credit_roles"."applies_to_release")
);
--> statement-breakpoint
CREATE TABLE "people"."ensembles" (
	"agent_id" uuid PRIMARY KEY NOT NULL,
	"agent_kind" text DEFAULT 'ENSEMBLE' NOT NULL,
	"ensemble_kind" text NOT NULL,
	"founded_year" smallint,
	"founded_month" smallint,
	"founded_day" smallint,
	"founded_circa" boolean DEFAULT false NOT NULL,
	"disbanded_year" smallint,
	"disbanded_month" smallint,
	"disbanded_day" smallint,
	"disbanded_circa" boolean DEFAULT false NOT NULL,
	"biography" text,
	CONSTRAINT "ensembles_agent_kind_ensemble" CHECK ("people"."ensembles"."agent_kind" = 'ENSEMBLE'),
	CONSTRAINT "ensembles_ensemble_kind_valid" CHECK ("people"."ensembles"."ensemble_kind" in ('ORCHESTRA', 'CHOIR', 'CHAMBER', 'BAND', 'OTHER')),
	CONSTRAINT "ensembles_founded_date_valid" CHECK (
      ("people"."ensembles"."founded_month" is null or "people"."ensembles"."founded_year" is not null)
      and ("people"."ensembles"."founded_day" is null or "people"."ensembles"."founded_month" is not null)
      and ("people"."ensembles"."founded_year" is null or "people"."ensembles"."founded_year" between 1 and 9999)
      and ("people"."ensembles"."founded_month" is null or "people"."ensembles"."founded_month" between 1 and 12)
      and ("people"."ensembles"."founded_day" is null or "people"."ensembles"."founded_day" between 1 and case
        when "people"."ensembles"."founded_month" in (4, 6, 9, 11) then 30
        when "people"."ensembles"."founded_month" = 2 then case
          when "people"."ensembles"."founded_year" % 4 = 0 and ("people"."ensembles"."founded_year" % 100 <> 0 or "people"."ensembles"."founded_year" % 400 = 0) then 29 else 28 end
        else 31 end)),
	CONSTRAINT "ensembles_disbanded_date_valid" CHECK (
      ("people"."ensembles"."disbanded_month" is null or "people"."ensembles"."disbanded_year" is not null)
      and ("people"."ensembles"."disbanded_day" is null or "people"."ensembles"."disbanded_month" is not null)
      and ("people"."ensembles"."disbanded_year" is null or "people"."ensembles"."disbanded_year" between 1 and 9999)
      and ("people"."ensembles"."disbanded_month" is null or "people"."ensembles"."disbanded_month" between 1 and 12)
      and ("people"."ensembles"."disbanded_day" is null or "people"."ensembles"."disbanded_day" between 1 and case
        when "people"."ensembles"."disbanded_month" in (4, 6, 9, 11) then 30
        when "people"."ensembles"."disbanded_month" = 2 then case
          when "people"."ensembles"."disbanded_year" % 4 = 0 and ("people"."ensembles"."disbanded_year" % 100 <> 0 or "people"."ensembles"."disbanded_year" % 400 = 0) then 29 else 28 end
        else 31 end)),
	CONSTRAINT "ensembles_founded_before_disbanded" CHECK (
    "people"."ensembles"."founded_year" is null or "people"."ensembles"."disbanded_year" is null
    or ("people"."ensembles"."founded_year", coalesce("people"."ensembles"."founded_month", 1), coalesce("people"."ensembles"."founded_day", 1))
       <= ("people"."ensembles"."disbanded_year", coalesce("people"."ensembles"."disbanded_month", 12), coalesce("people"."ensembles"."disbanded_day", 31)))
);
--> statement-breakpoint
CREATE TABLE "people"."persons" (
	"agent_id" uuid PRIMARY KEY NOT NULL,
	"agent_kind" text DEFAULT 'PERSON' NOT NULL,
	"birth_year" smallint,
	"birth_month" smallint,
	"birth_day" smallint,
	"birth_circa" boolean DEFAULT false NOT NULL,
	"death_year" smallint,
	"death_month" smallint,
	"death_day" smallint,
	"death_circa" boolean DEFAULT false NOT NULL,
	"biography" text,
	CONSTRAINT "persons_agent_kind_person" CHECK ("people"."persons"."agent_kind" = 'PERSON'),
	CONSTRAINT "persons_birth_date_valid" CHECK (
      ("people"."persons"."birth_month" is null or "people"."persons"."birth_year" is not null)
      and ("people"."persons"."birth_day" is null or "people"."persons"."birth_month" is not null)
      and ("people"."persons"."birth_year" is null or "people"."persons"."birth_year" between 1 and 9999)
      and ("people"."persons"."birth_month" is null or "people"."persons"."birth_month" between 1 and 12)
      and ("people"."persons"."birth_day" is null or "people"."persons"."birth_day" between 1 and case
        when "people"."persons"."birth_month" in (4, 6, 9, 11) then 30
        when "people"."persons"."birth_month" = 2 then case
          when "people"."persons"."birth_year" % 4 = 0 and ("people"."persons"."birth_year" % 100 <> 0 or "people"."persons"."birth_year" % 400 = 0) then 29 else 28 end
        else 31 end)),
	CONSTRAINT "persons_death_date_valid" CHECK (
      ("people"."persons"."death_month" is null or "people"."persons"."death_year" is not null)
      and ("people"."persons"."death_day" is null or "people"."persons"."death_month" is not null)
      and ("people"."persons"."death_year" is null or "people"."persons"."death_year" between 1 and 9999)
      and ("people"."persons"."death_month" is null or "people"."persons"."death_month" between 1 and 12)
      and ("people"."persons"."death_day" is null or "people"."persons"."death_day" between 1 and case
        when "people"."persons"."death_month" in (4, 6, 9, 11) then 30
        when "people"."persons"."death_month" = 2 then case
          when "people"."persons"."death_year" % 4 = 0 and ("people"."persons"."death_year" % 100 <> 0 or "people"."persons"."death_year" % 400 = 0) then 29 else 28 end
        else 31 end)),
	CONSTRAINT "persons_birth_before_death" CHECK (
    "people"."persons"."birth_year" is null or "people"."persons"."death_year" is null
    or ("people"."persons"."birth_year", coalesce("people"."persons"."birth_month", 1), coalesce("people"."persons"."birth_day", 1))
       <= ("people"."persons"."death_year", coalesce("people"."persons"."death_month", 12), coalesce("people"."persons"."death_day", 31)))
);
--> statement-breakpoint
ALTER TABLE "people"."agent_aliases" ADD CONSTRAINT "agent_aliases_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "people"."agents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "people"."agents" ADD CONSTRAINT "agents_source_id_metadata_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "metadata"."metadata_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "people"."ensembles" ADD CONSTRAINT "ensembles_agent_fk" FOREIGN KEY ("agent_id","agent_kind") REFERENCES "people"."agents"("id","agent_kind") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "people"."persons" ADD CONSTRAINT "persons_agent_fk" FOREIGN KEY ("agent_id","agent_kind") REFERENCES "people"."agents"("id","agent_kind") ON DELETE cascade ON UPDATE no action;