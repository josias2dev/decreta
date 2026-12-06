/**
 * Fase 5 da IA que só afirma com fonte: a peça pesquisa a lei antes de escrever.
 * O servidor busca na base de leis pelas teses, pelo tipo e pelas instruções; a
 * IA recebe a "Lei recuperada"; e o artigo que ela escrever fora da lista, dos
 * autos e das instruções sai marcado [CONFERIR A LEI: ...] no texto gravado, por
 * código. A base de leis aqui tem só os dispositivos que o teste guarda; os dados
 * do caso são inventados.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { checarPeca } from "@decreta/core";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "@decreta/db/testing";
import { armazenamentoEmMemoria } from "@decreta/documentos";
import { createApp } from "../src/app.ts";
import { createAuth } from "../src/auth.ts";
import { createLogMailer } from "../src/email.ts";
import { readEnv } from "../src/env.ts";
import { criarEscritorio } from "../src/escritorio-novo.ts";
import { createRotas } from "../src/rotas/index.ts";
import { iaFalsa } from "./ia-falsa.ts";

/** Dispositivos guardados na base de leis do teste. */
const LEIS = [
  { sigla: "CDC", dispositivo: "art14", texto: "O fornecedor de serviços responde, independentemente da existência de culpa, pela reparação dos danos causados aos consumidores por defeitos relativos à prestação dos serviços." },
  { sigla: "CDC", dispositivo: "art6_inc8", texto: "a facilitação da defesa de seus direitos, inclusive com a inversão do ônus da prova, a seu favor, no processo civil." },
  { sigla: "CPC", dispositivo: "art1003_par6", texto: "O recorrente comprovará a ocorrência de feriado local no ato de interposição do recurso." },
  { sigla: "CPC", dispositivo: "art337", texto: "Incumbe ao réu, antes de discutir o mérito, alegar a inexistência ou nulidade da citação." },
  { sigla: "CPC", dispositivo: "art999", texto: "(Revogado)", revogado: true },
];

describe.skipIf(!hasTestDatabase)("a peça pesquisa a lei antes de escrever", () => {
  let t: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let cookie = "";
  let processoId = "";
  const ia = iaFalsa();
  /** O normas.leg.br não é chamado: tudo que a peça usa é local. */
  const idasAFonte: string[] = [];
  const fetch = (async (url: string) => {
    idasAFonte.push(String(url));
    return Response.json({ urn: "?" });
  }) as unknown as typeof globalThis.fetch;
  const env = readEnv({ DATABASE_URL: "postgres://unused@localhost/unused", BETTER_AUTH_SECRET: randomBytes(32).toString("hex"), BETTER_AUTH_URL: "http://localhost:8787" });

  const call = (path: string, init: RequestInit & { json?: unknown } = {}) =>
    app.request(`/api/app${path}`, {
      ...init,
      headers: { "content-type": "application/json", origin: env.WEB_ORIGIN, cookie },
      body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    });
  const json = async <T = any>(r: Response | Promise<Response>): Promise<T> => (await r).json() as Promise<T>;
  const pedidoDaPeca = () => JSON.stringify(ia.pedidos["gerar-documento"]);

  /** Gera a peça e espera o texto chegar inteiro, como a tela faz antes de abrir a peça. */
  async function gerar(texto: string, corpo: Record<string, unknown> = {}): Promise<{ id: string; transmitido: string }> {
    ia.respostas["gerar-documento"] = texto;
    const r = await call("/pecas", { method: "POST", json: { processoId, tipo: "contestacao", instrucoes: "", ...corpo } });
    expect(r.status).toBe(200);
    return { id: r.headers.get("x-peca-id")!, transmitido: await r.text() };
  }

  beforeAll(async () => {
    t = await createTestDatabase();
    for (const l of LEIS)
      await t.owner`insert into acervo_dispositivos (chave, sigla, urn, dispositivo, texto, revogado, url, hash)
        values (${`dispositivo:${l.sigla}:${l.dispositivo}`}, ${l.sigla}, ${`urn:teste:${l.sigla}`}, ${l.dispositivo}, ${l.texto}, ${l.revogado ?? false}, ${`https://normas.leg.br/?urn=teste!${l.dispositivo}`}, ${l.dispositivo})`;
    const auth = createAuth(t.db, env);
    const rotas = createRotas({ db: t.db, auth, ia, arquivos: armazenamentoEmMemoria(), mailer: createLogMailer(() => {}), telas: "https://decreta.local", captura: { db: t.db, datajudKey: "", fetch }, maxArquivoBytes: 5e6, enfileirar: async () => {}, log: () => {} });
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

  test("a lista recuperada chega ao pedido da peça: pelas instruções e pelas teses da estratégia, com o rótulo do servidor", async () => {
    const estrategia = {
      teoria: "",
      teses: [{ id: "t1", titulo: "Recurso tempestivo", fundamento: "comprovação do feriado local na interposição do recurso", evidencias: [], falta: null }],
      provas: [],
      capitulos: [],
      perguntas: [],
    };
    await gerar("# Contestação", { instrucoes: "Defeito na prestação dos serviços: o fornecedor responde pela reparação dos danos. Ver o art. 999 do CPC.", estrategia });
    const pedido = pedidoDaPeca();
    expect(pedido).toContain("## Lei recuperada");
    expect(pedido).toContain("art. 14 do CDC: O fornecedor de serviços responde");
    expect(pedido).toContain("art. 1.003, § 6º, do CPC: O recorrente comprovará");
    // O artigo do catálogo (contestação: CPC, art. 337) vem pela chave, com o texto.
    expect(pedido).toContain("art. 337 do CPC: Incumbe ao réu");
    // O revogado não entra na lista, mesmo citado nas instruções.
    expect(pedido).not.toContain("art. 999 do CPC: (Revogado)");
    expect(idasAFonte).toEqual([]);
  });

  test("artigo fora da lista: a peça gravada traz a marca, e ela é pendência; o da lista, o do catálogo e o das instruções ficam como estão", async () => {
    const escrito = [
      "# Contestação",
      "O fornecedor responde pelo defeito, nos termos do art. 14 do CDC.",
      "Antes do mérito, a preliminar do art. 337 do CPC.",
      "A autora invoca o art. 186 do CC, como pedido.",
      "O art. 9.999 do CPC nada diz sobre o caso.",
    ].join("\n\n");
    const { id, transmitido } = await gerar(escrito, { instrucoes: "Rebater o art. 186 do CC: o fornecedor de serviços responde pela reparação dos danos." });
    // O que chegou aos pedaços é o que a IA escreveu; a marca entra no texto final gravado.
    expect(transmitido).toBe(escrito);
    const peca = await json(call(`/pecas/${id}`));
    expect(peca.texto).toBe(escrito.replace("art. 9.999 do CPC", "art. 9.999 do CPC [CONFERIR A LEI: art. 9.999 do CPC]"));
    // A versão da IA guardada para a revisão também leva a marca: ela é da entrega, não da pessoa.
    expect((await t.owner`select texto_gerado from pecas where id = ${id}`)[0]!.texto_gerado).toBe(peca.texto);
    const pontos = checarPeca(peca.texto).filter((p) => p.tipo === "lei_sem_fonte");
    expect(pontos.map((p) => p.trecho)).toEqual(["[CONFERIR A LEI: art. 9.999 do CPC]"]);
    // A verificação vê cada citação uma vez só, sem contar a de dentro da marca.
    expect(peca.verificacao.atual).toBe(true);
    expect(peca.verificacao.citacoes.map((c: any) => c.trecho)).toEqual(["art. 14 do CDC", "art. 337 do CPC", "art. 186 do CC", "art. 9.999 do CPC"]);
  });

  test("a conferência dos fatos e a revisão continuam valendo sobre o texto marcado", async () => {
    const { id } = await gerar("# Contestação\n\nO art. 8.888 do CPC nada diz.");
    const conferida = await json(call(`/pecas/${id}/conferir-fatos`, { method: "POST" }));
    expect(conferida.texto).toContain("[CONFERIR A LEI: art. 8.888 do CPC]");
    // O artigo fora da base sai não verificado: a revisão pede a confirmação do advogado antes (o portão da fase 6).
    expect((await call(`/pecas/${id}`, { method: "PUT", json: { situacao: "revisada" } })).status).toBe(409);
    expect((await call(`/pecas/${id}/citacoes/confirmar`, { method: "POST", json: { chave: "dispositivo:CPC:art8888", trecho: "art. 8.888 do CPC" } })).status).toBe(200);
    const r = await call(`/pecas/${id}`, { method: "PUT", json: { situacao: "revisada" } });
    expect(r.status).toBe(200);
  });

  test("no ajuste, o artigo novo fora da lista sai marcado na proposta; o que já estava no texto, não", async () => {
    const { id } = await gerar("# Contestação\n\nO fornecedor responde, nos termos do art. 14 do CDC.", { instrucoes: "O fornecedor de serviços responde pela reparação dos danos." });
    ia.respostas["ajustar-peca"] = { trocas: [{ de: "nos termos do art. 14 do CDC.", para: "nos termos do art. 14 do CDC e do art. 7.777 do CC." }], resumo: "Acrescentei o artigo.", recusa: null };
    const r = await json(call(`/pecas/${id}/ajuste`, { method: "POST", json: { pedido: "Acrescente outro fundamento sobre o fornecedor de serviços" } }));
    expect(r.texto).toBe("# Contestação\n\nO fornecedor responde, nos termos do art. 14 do CDC e do art. 7.777 do CC [CONFERIR A LEI: art. 7.777 do CC].");
    // O ajuste também recebeu a lei recuperada pelo pedido.
    expect(JSON.stringify(ia.pedidos["ajustar-peca"])).toContain("Lei recuperada");
  });
});
