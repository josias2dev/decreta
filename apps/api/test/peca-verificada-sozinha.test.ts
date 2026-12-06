/**
 * Fase 1 da IA que só afirma com fonte: a peça é verificada sozinha. Ao fim de
 * gerar, de aplicar um ajuste e de conferir os fatos, cada citação já tem o selo,
 * sem ninguém apertar "Verificar". Editar o texto à mão faz a verificação caducar.
 * As fontes são de mentira; os dados do caso, inventados.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "@decreta/db/testing";
import { armazenamentoEmMemoria } from "@decreta/documentos";
import { createApp } from "../src/app.ts";
import { createAuth } from "../src/auth.ts";
import { createLogMailer } from "../src/email.ts";
import { readEnv } from "../src/env.ts";
import { criarEscritorio } from "../src/escritorio-novo.ts";
import { createRotas } from "../src/rotas/index.ts";
import { iaFalsa } from "./ia-falsa.ts";

const URN_CPC = "urn:lex:br:federal:lei:2015-03-16;13105";
const CPC = {
  legislationIdentifier: URN_CPC,
  name: "Lei nº 13.105 de 16/03/2015",
  alternateName: ["LEI-13105-2015-03-16", "Código de Processo Civil (2015) (CPC)"],
  dateModified: "2025-03-13",
  hasPart: [
    {
      legislationIdentifier: `${URN_CPC}!art927_par5`,
      "@id": `https://normas.leg.br/?urn=${URN_CPC}!art927_par5`,
      workExample: [{ legislationType: "Original_Version", legislationDate: "2015-03-16", text: "Os tribunais darão publicidade a seus precedentes." }],
    },
  ],
};

/** O normas.leg.br e o BNP de mentira, contando os pedidos. */
function fontes() {
  const pedidos = { normas: 0, bnp: 0 };
  const fetch = (async (url: string) => {
    const u = String(url);
    if (u.includes("normas.leg.br")) {
      pedidos.normas++;
      return Response.json(u.includes("13105") ? CPC : { urn: "?" });
    }
    if (u.includes("pangeabnp")) {
      pedidos.bnp++;
      return Response.json({ total: 0, resultados: [] });
    }
    return new Response("não encontrado", { status: 404 });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, pedidos };
}

const GERADA = ["# Contestação", "Os precedentes têm publicidade, nos termos do art. 927, § 5º, do CPC.", "O art. 9.999 do CPC nada diz sobre o caso."].join("\n\n");

describe.skipIf(!hasTestDatabase)("a peça é verificada sozinha", () => {
  let t: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let cookie = "";
  let processoId = "";
  let pecaId = "";
  const ia = iaFalsa();
  const f = fontes();
  const env = readEnv({ DATABASE_URL: "postgres://unused@localhost/unused", BETTER_AUTH_SECRET: randomBytes(32).toString("hex"), BETTER_AUTH_URL: "http://localhost:8787" });

  const call = (path: string, init: RequestInit & { json?: unknown } = {}) =>
    app.request(`/api/app${path}`, {
      ...init,
      headers: { "content-type": "application/json", origin: env.WEB_ORIGIN, cookie },
      body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    });
  const json = async <T = any>(r: Response | Promise<Response>): Promise<T> => (await r).json() as Promise<T>;
  const selos = (peca: any) => peca.verificacao.citacoes.map((c: any) => [c.trecho, c.selo]);

  /** Gera a peça e espera o texto chegar inteiro, como a tela faz antes de abrir a peça. */
  async function gerar(texto: string): Promise<string> {
    ia.respostas["gerar-documento"] = texto;
    const r = await call("/pecas", { method: "POST", json: { processoId, tipo: "contestacao", instrucoes: "" } });
    expect(r.status).toBe(200);
    const id = r.headers.get("x-peca-id")!;
    await r.text();
    return id;
  }

  beforeAll(async () => {
    t = await createTestDatabase();
    const auth = createAuth(t.db, env);
    const rotas = createRotas({ db: t.db, auth, ia, arquivos: armazenamentoEmMemoria(), mailer: createLogMailer(() => {}), telas: "https://decreta.local", captura: { db: t.db, datajudKey: "", fetch: f.fetch }, maxArquivoBytes: 5e6, enfileirar: async () => {}, log: () => {} });
    app = createApp({ db: t.db, env, auth, rotas, log: () => {} });
    const { organizationId } = await criarEscritorio(t.db, auth, {
      nome: "Escritório de Teste",
      slug: "teste",
      dono: { email: "teste@exemplo.adv.br", nome: "Advogada de Teste", senha: "senha-bem-longa-123", cargo: "Advogada", oabNumero: "12.345", oabUf: "SC" },
    });
    const entrou = await app.request("/api/auth/sign-in/email", { method: "POST", headers: { "content-type": "application/json", origin: env.WEB_ORIGIN }, body: JSON.stringify({ email: "teste@exemplo.adv.br", password: "senha-bem-longa-123" }) });
    cookie = entrou.headers.get("set-cookie")?.split(";")[0] ?? "";
    await app.request("/api/auth/organization/set-active", { method: "POST", headers: { "content-type": "application/json", cookie, origin: env.WEB_ORIGIN }, body: JSON.stringify({ organizationId }) });
    const cliente = await json(call("/clientes", { method: "POST", json: { nome: "Cliente de Teste" } }));
    processoId = (await json(call("/processos", { method: "POST", json: { cnj: null, tipo: "extrajudicial", titulo: "Cliente de Teste × Empresa de Teste", clienteId: cliente.id, partes: [{ nome: "Cliente de Teste", polo: "ativo", cliente: true }] } }))).id;
  }, 120_000);

  afterAll(async () => {
    await t?.drop();
  });

  test("a peça gerada já volta com o selo de cada citação, sem apertar Verificar", async () => {
    pecaId = await gerar(GERADA);
    const peca = await json(call(`/pecas/${pecaId}`));
    // A base de leis deste teste está vazia: os dois artigos saem com a marca de conferir a lei (fase 5), e cada um conta uma vez só na verificação.
    expect(peca.texto).toBe(GERADA.replace("art. 927, § 5º, do CPC", "$& [CONFERIR A LEI: art. 927, § 5º, do CPC]").replace("art. 9.999 do CPC", "$& [CONFERIR A LEI: art. 9.999 do CPC]"));
    expect(peca.verificacao).toMatchObject({ atual: true, resumo: { verificadas: 1, comRessalva: 0, naoVerificadas: 1 } });
    expect(selos(peca)).toEqual([
      ["art. 927, § 5º, do CPC", "verificada"],
      ["art. 9.999 do CPC", "nao_verificada"],
    ]);
    // O CPC foi baixado uma vez, para as duas citações.
    expect(f.pedidos.normas).toBe(1);
  });

  test("editar o texto à mão faz a verificação deixar de valer", async () => {
    expect((await call(`/pecas/${pecaId}`, { method: "PUT", json: { texto: `${GERADA}\n\nPedido final.` } })).status).toBe(200);
    expect((await json(call(`/pecas/${pecaId}`))).verificacao.atual).toBe(false);
  });

  test("aplicar o ajuste da IA confere de novo o texto novo", async () => {
    const ajustado = "# Contestação\n\nOs precedentes têm publicidade, nos termos do art. 927, § 5º, do CPC.";
    expect((await call(`/pecas/${pecaId}`, { method: "PUT", json: { texto: ajustado, ajuste: true } })).status).toBe(200);
    const peca = await json(call(`/pecas/${pecaId}`));
    expect(peca.verificacao.atual).toBe(true);
    expect(selos(peca)).toEqual([["art. 927, § 5º, do CPC", "verificada"]]);
  });

  test("a conferência dos fatos marca o texto, e a verificação continua valendo para o texto marcado", async () => {
    const id = await gerar(`${GERADA}\n\nVer o REsp 1.737.412/SE.`);
    expect((await json(call(`/pecas/${id}`))).verificacao.atual).toBe(true);
    const conferida = await json(call(`/pecas/${id}/conferir-fatos`, { method: "POST" }));
    expect(conferida.texto).toContain("[A COMPROVAR: julgado fora do acervo]");
    const peca = await json(call(`/pecas/${id}`));
    expect(peca.texto).toBe(conferida.texto);
    expect(peca.verificacao.atual).toBe(true);
    expect(selos(peca)).toEqual([
      ["art. 927, § 5º, do CPC", "verificada"],
      ["art. 9.999 do CPC", "nao_verificada"],
      ["REsp 1.737.412/SE", "nao_verificada"],
    ]);
  });

  test("o botão Verificar continua funcionando", async () => {
    const r = await call(`/pecas/${pecaId}/verificar`, { method: "POST" });
    expect(r.status).toBe(200);
    expect((await json(r)).resumo).toEqual({ verificadas: 1, comRessalva: 0, naoVerificadas: 0 });
  });

  test("se a conferência falhar, a peça gerada sai com cada citação não verificada, nunca sem verificação", async () => {
    // A lei guardada estragada faz a conferência quebrar no meio.
    await t.owner`update acervo_normas set dispositivos = 'null'::jsonb where sigla = 'CPC'`;
    const id = await gerar(GERADA);
    const peca = await json(call(`/pecas/${id}`));
    expect(peca.verificacao).toMatchObject({ atual: true, resumo: { verificadas: 0, comRessalva: 0, naoVerificadas: 2 } });
    expect(selos(peca)).toEqual([
      ["art. 927, § 5º, do CPC", "nao_verificada"],
      ["art. 9.999 do CPC", "nao_verificada"],
    ]);
    expect(peca.verificacao.citacoes[0].motivo).toBe("Não deu para conferir agora. Confira na fonte antes de usar.");
  });
});
