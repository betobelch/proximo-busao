CREATE TABLE "intervalos_hora" (
	"linha_id" integer NOT NULL,
	"data" date NOT NULL,
	"hora" smallint NOT NULL,
	"amostras" integer NOT NULL,
	"soma_minutos" double precision NOT NULL,
	"soma_quadrados" double precision NOT NULL,
	CONSTRAINT "intervalos_hora_linha_id_data_hora_pk" PRIMARY KEY("linha_id","data","hora")
);
--> statement-breakpoint
CREATE TABLE "posicoes" (
	"linha_id" integer NOT NULL,
	"prefixo" text NOT NULL,
	"capturada_em" timestamp with time zone NOT NULL,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	CONSTRAINT "posicoes_linha_id_capturada_em_prefixo_pk" PRIMARY KEY("linha_id","capturada_em","prefixo")
);
--> statement-breakpoint
CREATE INDEX "posicoes_capturada_em" ON "posicoes" USING btree ("capturada_em");