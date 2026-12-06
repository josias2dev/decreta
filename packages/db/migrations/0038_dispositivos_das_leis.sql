CREATE TABLE "acervo_dispositivos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chave" text NOT NULL,
	"sigla" text NOT NULL,
	"urn" text NOT NULL,
	"dispositivo" text NOT NULL,
	"texto" text NOT NULL,
	"vigente_desde" date,
	"vigente_ate" date,
	"revogado" boolean DEFAULT false NOT NULL,
	"so_redacao_atual" boolean DEFAULT false NOT NULL,
	"url" text NOT NULL,
	"hash" text NOT NULL,
	"capturado_em" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "acervo_dispositivos_chave_idx" ON "acervo_dispositivos" USING btree ("chave");--> statement-breakpoint
CREATE INDEX "acervo_dispositivos_sigla_idx" ON "acervo_dispositivos" USING btree ("sigla");--> statement-breakpoint
CREATE INDEX "acervo_dispositivos_busca_idx" ON "acervo_dispositivos" USING gin (to_tsvector('portuguese', "texto"));