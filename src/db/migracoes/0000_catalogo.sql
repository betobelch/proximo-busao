CREATE TABLE "linhas" (
	"id" integer PRIMARY KEY NOT NULL,
	"letreiro" text NOT NULL,
	"sentido" smallint NOT NULL,
	"origem" text NOT NULL,
	"destino" text NOT NULL,
	"circular" boolean NOT NULL,
	"vista_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "paradas" (
	"id" integer PRIMARY KEY NOT NULL,
	"nome" text NOT NULL,
	"endereco" text,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"vista_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "paradas_posicao" ON "paradas" USING btree ("latitude","longitude");