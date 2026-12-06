ALTER TABLE "pecas" ADD COLUMN "fundamentos" jsonb;--> statement-breakpoint
ALTER TABLE "pecas" ADD COLUMN "confirmacoes" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "revisoes_de_peca" ADD COLUMN "confirmacoes" jsonb DEFAULT '[]'::jsonb NOT NULL;