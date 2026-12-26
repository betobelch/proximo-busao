CREATE TABLE "alertas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"linha_id" integer NOT NULL,
	"parada_id" integer NOT NULL,
	"minutos" smallint NOT NULL,
	"dias" smallint[] NOT NULL,
	"hora_inicio" text NOT NULL,
	"hora_fim" text NOT NULL,
	"canal" text NOT NULL,
	"destino" text,
	"segredo" text,
	"codigo_vinculo" text,
	"chave_hash" text NOT NULL,
	"ativo" boolean NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alertas_codigo_vinculo_unique" UNIQUE("codigo_vinculo")
);
--> statement-breakpoint
CREATE TABLE "disparos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"alerta_id" uuid NOT NULL,
	"janela" date NOT NULL,
	"aviso" jsonb NOT NULL,
	"estado" text DEFAULT 'pendente' NOT NULL,
	"criado_em" timestamp with time zone DEFAULT now() NOT NULL,
	"enviado_em" timestamp with time zone,
	CONSTRAINT "disparos_uma_vez_por_janela" UNIQUE("alerta_id","janela")
);
--> statement-breakpoint
ALTER TABLE "disparos" ADD CONSTRAINT "disparos_alerta_id_alertas_id_fk" FOREIGN KEY ("alerta_id") REFERENCES "public"."alertas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "alertas_ativos" ON "alertas" USING btree ("parada_id") WHERE ativo;--> statement-breakpoint
CREATE INDEX "alertas_destino" ON "alertas" USING btree ("destino");--> statement-breakpoint
CREATE INDEX "disparos_pendentes" ON "disparos" USING btree ("criado_em") WHERE estado = 'pendente';