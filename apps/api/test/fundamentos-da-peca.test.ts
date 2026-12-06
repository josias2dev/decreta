/**
 * Fase 6 da IA que só afirma com fonte: a auditoria assistida dos fundamentos da
 * peça, o estado "conferida" derivado pelo servidor e o portão da revisão. A IA é
 * de mentira; a base de leis e o acervo têm só o que o teste guarda; os dados do
 * caso são inventados.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { acervoDocumentos } from "@decreta/db";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "@decreta/db/testing";
import { armazenamentoEmMemoria } from "@decreta/documentos";
import { createApp } from "../src/app.ts";
import { createAuth } from "../src/auth.ts";
import { createLogMailer } from "../src/email.ts";
import { readEnv } from "../src/env.ts";
import { criarEscritorio } from "../src/escritorio-novo.ts";
import { createRotas } from "../src/rotas/index.ts";
import { rascunhoDoPrazo } from "../src/servicos/rascunho.ts";
import { iaFalsa } from "./ia-falsa.ts";

const ART_14 = "O fornecedor de serviços responde, independentemente da existência de culpa, pela reparação dos danos causados aos consumidores por defeitos relativos à prestação dos serviços.";
const RESPONDE = "O fornecedor responde sem culpa pelos danos do serviço, nos termos do art. 14 do CDC.";
const PRESUMIDO = "O dano moral é presumido no atraso de entrega.";
/** Pelas instruções, a base de leis recupera o art. 14 do CDC antes de escrever. */
const INSTRUCOES = "Defeito na prestação dos serviços: o fornecedor responde pela reparação dos danos.";
const TEXTO = ["# Contestação", "## Do direito", RESPONDE, PRESUMIDO, "Requer a improcedência."].join("\n\n");

const fundamentado = { afirmacao: RESPONDE, resumo: "responsabilidade objetiva do fornecedor", chave: "dispositivo:CDC:art14", trecho: "responde, independentemente da existência de culpa, pela reparação dos danos" };
const semChave = { afirmacao: PRESUMIDO, resumo: "dano moral presumido no atraso", chave: null, trecho: null };

describe.skipIf(!hasTestDatabase)("a auditoria dos fundamentos e o estado conferida", () => {
  let t: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let cookie = "";
  let orgId = "";
  let processoId = "";
  let processoSemIa = "";
  const ia = iaFalsa();
  const logs: string[] = [];
  /** O normas.leg.br não é chamado: a lei que a peça usa é local. O que não está na base sai não verificado. */
  const fetch = (async () => Response.json({ urn: "?" })) as unknown as typeof globalThis.fetch;
  const env = readEnv({ DATABASE_URL: "postgres://unused@localhost/unused", BETTER_AUTH_SECRET: randomBytes(32).toString("hex"), BETTER_AUTH_URL: "http://localhost:8787" });

  const call = (path: string, init: RequestInit & { json?: unknown } = {}) =>
    app.request(`/api/app${path}`, {
      ...init,
      headers: { "content-type": "application/json", origin: env.WEB_ORIGIN, cookie },
      body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    });
  const json = async <T = any>(r: Response | Promise<Response>): Promise<T> => (await r).json() as Promise<T>;
  const gerar = async (texto: string, corpo: Record<string, unknown> = {}) => {
    ia.respostas["gerar-documento"] = texto;
    const r = await call("/pecas", { method: "POST", json: { processoId, tipo: "contestacao", instrucoes: INSTRUCOES, ...corpo } });
    expect(r.status).toBe(200);
    await r.text();
    return r.headers.get("x-peca-id")!;
  };
  const conferir = (pecaId: string) => json(call(`/pecas/${pecaId}/conferir-fatos`, { method: "POST" }));
  const peca = (pecaId: string) => json(call(`/pecas/${pecaId}`));
  const revisar = (pecaId: string) => call(`/pecas/${pecaId}`, { method: "PUT", json: { situacao: "revisada" } });

  beforeAll(async () => {
    t = await createTestDatabase();
    await t.owner`insert into acervo_dispositivos (chave, sigla, urn, dispositivo, texto, url, hash)
      values ('dispositivo:CDC:art14', 'CDC', 'urn:teste:CDC', 'art14', ${ART_14}, 'https://normas.leg.br/?urn=teste!art14', 'h14')`;
    await t.db.insert(acervoDocumentos).values({ chave: "sumula:STJ:608", fonte: "cnj_bnp", situacao: "Vigente", texto: "Aplica-se o Código de Defesa do Consumidor aos contratos de plano de saúde, salvo os administrados por entidades de autogestão.", url: "https://bnp.exemplo/608", hash: "a" });
    const auth = createAuth(t.db, env);
    const rotas = createRotas({ db: t.db, auth, ia, arquivos: armazenamentoEmMemoria(), mailer: createLogMailer(() => {}), telas: "https://decreta.local", captura: { db: t.db, datajudKey: "", fetch }, maxArquivoBytes: 5e6, enfileirar: async () => {}, log: (m) => logs.push(m) });
    app = createApp({ db: t.db, env, auth, rotas, log: () => {} });
    ({ organizationId: orgId } = await criarEscritorio(t.db, auth, {
      nome: "Escritório de Teste",
      slug: "teste",
      dono: { email: "teste@exemplo.adv.br", nome: "Advogada de Teste", senha: "senha-bem-longa-123", cargo: "Advogada", oabNumero: "12.345", oabUf: "SC" },
    }));
    const entrou = await app.request("/api/auth/sign-in/email", { method: "POST", headers: { "content-type": "application/json", origin: env.WEB_ORIGIN }, body: JSON.stringify({ email: "teste@exemplo.adv.br", password: "senha-bem-longa-123" }) });
    cookie = entrou.headers.get("set-cookie")?.split(";")[0] ?? "";
    await app.request("/api/auth/organization/set-active", { method: "POST", headers: { "content-type": "application/json", cookie, origin: env.WEB_ORIGIN }, body: JSON.stringify({ organizationId: orgId }) });
    const cliente = await json(call("/clientes", { method: "POST", json: { nome: "Cliente de Teste" } }));
    processoId = (await json(call("/processos", { method: "POST", json: { cnj: null, tipo: "extrajudicial", titulo: "Cliente de Teste × Loja de Teste", clienteId: cliente.id, partes: [{ nome: "Cliente de Teste", polo: "ativo", cliente: true }] } }))).id;
    const semIa = await json(call("/clientes", { method: "POST", json: { nome: "Cliente Sem IA", semIa: true } }));
    processoSemIa = (await json(call("/processos", { method: "POST", json: { cnj: null, tipo: "extrajudicial", titulo: "Cliente Sem IA × Banco", clienteId: semIa.id, partes: [{ nome: "Cliente Sem IA", polo: "ativo", cliente: true }] } }))).id;
  }, 120_000);

  afterAll(async () => {
    await t?.drop();
  });

  test("tese sem chave recebe a marca no texto, e a peça não fica conferida", async () => {
    const pecaId = await gerar(TEXTO);
    ia.respostas["ligar-fatos"] = { fatos: [] };
    ia.respostas["ligar-fundamentos"] = { afirmacoes: [fundamentado, semChave] };
    ia.respostas["conferir-citacao"] = { veredito: "sim", justificativa: "O trecho diz isso." };
    const r = await conferir(pecaId);
    expect(r.texto).toContain("atraso de entrega. [CONFERIR O FUNDAMENTO: dano moral presumido no atraso]");
    // A IA recebeu a lei que a peça citou, pela chave e com o texto guardado.
    expect(JSON.stringify(ia.pedidos["ligar-fundamentos"])).toContain("dispositivo:CDC:art14 (art. 14 do CDC)");

    const p = await peca(pecaId);
    expect(p.texto).toBe(r.texto);
    expect(p.fundamentos).toMatchObject({ atual: true, semLigacao: null, resumo: { fundamentados: 1, aConferir: 1 } });
    expect(p.fundamentos.fundamentos.map((f: any) => [f.situacao, f.rotulo])).toEqual([
      ["fundamentado", "art. 14 do CDC"],
      ["a_conferir", null],
    ]);
    // Cada conferência guarda as próprias chamadas.
    expect(p.conferencia.procedencia.chamadas.map((c: any) => c.metodo)).toEqual(["ligar-fatos"]);
    expect(p.fundamentos.procedencia.chamadas.map((c: any) => c.metodo)).toEqual(["ligar-fundamentos", "conferir-citacao"]);
    expect(p.verificacao.atual).toBe(true);
    expect(p.conferida).toEqual({ conferida: false, faltam: ["1 fundamento a conferir."] });
  });

  test("com cada fundamento ligado à lei, nada pendente e as três conferências atuais, a peça fica conferida", async () => {
    const pecaId = await gerar(["# Contestação", "## Do direito", RESPONDE].join("\n\n"));
    ia.respostas["ligar-fatos"] = { fatos: [] };
    ia.respostas["ligar-fundamentos"] = { afirmacoes: [fundamentado] };
    ia.respostas["conferir-citacao"] = { veredito: "sim", justificativa: "O trecho diz isso." };
    await conferir(pecaId);
    expect((await peca(pecaId)).conferida).toEqual({ conferida: true, faltam: [] });
  });

  test("chave inventada e trecho que não está no texto guardado não passam, e nem vão à sustentação", async () => {
    const pecaId = await gerar(TEXTO);
    ia.respostas["ligar-fatos"] = { fatos: [] };
    ia.respostas["ligar-fundamentos"] = { afirmacoes: [{ ...fundamentado, trecho: "o fornecedor responde sempre, sem exceção nenhuma" }, { ...semChave, chave: "sumula:STJ:9999", trecho: "Uma súmula escrita de memória." }] };
    ia.chamadas.length = 0;
    const r = await conferir(pecaId);
    expect(ia.chamadas).not.toContain("conferir-citacao");
    expect(r.texto).toContain("art. 14 do CDC. [CONFERIR O FUNDAMENTO: responsabilidade objetiva do fornecedor]");
    expect(r.texto).toContain("atraso de entrega. [CONFERIR O FUNDAMENTO: dano moral presumido no atraso]");
    expect((await peca(pecaId)).fundamentos.fundamentos.map((f: any) => f.motivo)).toEqual(["O trecho citado não está no texto de art. 14 do CDC.", "A IA apontou uma fonte que a peça não recuperou."]);
  });

  test("conferir de novo não acrescenta marca nem aponta a marca da auditoria como fato sem fonte", async () => {
    const NOS_FATOS = "A ré, como fornecedora, responde objetivamente pelos danos do serviço prestado ao autor.";
    const pecaId = await gerar(["# Contestação", "## Dos fatos", NOS_FATOS, "O autor nada provou sobre o atraso.", "## Do direito", "Requer a improcedência."].join("\n\n"));
    ia.respostas["ligar-fundamentos"] = { afirmacoes: [{ afirmacao: NOS_FATOS, resumo: "responsabilidade objetiva da ré pelo serviço", chave: null, trecho: null }] };
    // A frase está ligada às instruções: na seção de fatos, a marca da auditoria fica sozinha depois dela.
    ia.respostas["ligar-fatos"] = { fatos: [{ afirmacao: NOS_FATOS, fonte: "I", trecho: "o fornecedor responde pela reparação dos danos", falta: null }] };
    const uma = await conferir(pecaId);
    expect(uma.texto).toContain(`${NOS_FATOS} [CONFERIR O FUNDAMENTO: responsabilidade objetiva da ré pelo serviço]\n`);
    const duas = await conferir(pecaId);
    expect(duas.texto).toBe(uma.texto);
    // Com a frase sem fonte, a marca dos fatos vem antes, colada à frase.
    const outra = await gerar(["# Contestação", "## Dos fatos", NOS_FATOS, "## Do direito", "Requer a improcedência."].join("\n\n"));
    ia.respostas["ligar-fatos"] = { fatos: [] };
    const tres = await conferir(outra);
    expect(tres.texto).toContain(`${NOS_FATOS} [A COMPROVAR: sem fonte nos autos] [CONFERIR O FUNDAMENTO: responsabilidade objetiva da ré pelo serviço]\n`);
    expect((await conferir(outra)).texto).toBe(tres.texto);
  });

  test("editar a peça faz as três conferências caducarem juntas", async () => {
    const pecaId = await gerar(["# Contestação", "## Do direito", RESPONDE].join("\n\n"));
    ia.respostas["ligar-fatos"] = { fatos: [] };
    ia.respostas["ligar-fundamentos"] = { afirmacoes: [fundamentado] };
    ia.respostas["conferir-citacao"] = { veredito: "sim", justificativa: "O trecho diz isso." };
    await conferir(pecaId);
    await call(`/pecas/${pecaId}`, { method: "PUT", json: { texto: `${RESPONDE} Outra frase.` } });
    const p = await peca(pecaId);
    expect([p.verificacao.atual, p.conferencia.atual, p.fundamentos.atual]).toEqual([false, false, false]);
    expect(p.conferida.conferida).toBe(false);
  });

  test("a IA que falha deixa a peça sem conferida e com aviso, nunca lisa", async () => {
    const pecaId = await gerar(TEXTO);
    ia.respostas["ligar-fatos"] = { fatos: [] };
    ia.respostas["ligar-fundamentos"] = "isto não é o formato pedido";
    const r = await conferir(pecaId);
    expect(r.texto).not.toContain("CONFERIR O FUNDAMENTO");
    const p = await peca(pecaId);
    expect(p.fundamentos).toMatchObject({ atual: true, semLigacao: "ia_falhou", fundamentos: [] });
    expect(p.conferida).toEqual({ conferida: false, faltam: ["A auditoria assistida dos fundamentos não rodou: a IA falhou. Confira de novo."] });
    expect(logs).toContain("a auditoria dos fundamentos falhou");

    // A sustentação que falha também não deixa passar: o fundamento fica sem veredito.
    ia.respostas["ligar-fundamentos"] = { afirmacoes: [fundamentado] };
    ia.respostas["conferir-citacao"] = "isto não é o formato pedido";
    await conferir(pecaId);
    const sem = await peca(pecaId);
    expect(sem.fundamentos.fundamentos[0].situacao).toBe("sem_veredito");
    expect(sem.conferida.faltam).toContain("1 fundamento ficou sem o veredito da IA. Confira de novo.");
  });

  test("cliente sem IA: nada vai ao modelo, e a peça não fica conferida", async () => {
    const m = await json(call("/pecas/manual", { method: "POST", json: { processoId: processoSemIa, tipo: "outro", texto: TEXTO } }));
    await call(`/pecas/${m.id}/verificar`, { method: "POST" });
    ia.chamadas.length = 0;
    const r = await conferir(m.id);
    expect(ia.chamadas).toEqual([]);
    expect(r.texto).toBe(TEXTO);
    const p = await peca(m.id);
    expect(p.fundamentos).toMatchObject({ atual: true, semLigacao: "cliente_sem_ia" });
    expect(p.conferida.conferida).toBe(false);
    expect(p.conferida.faltam).toContain("A auditoria assistida dos fundamentos não rodou: o cliente recusou o uso de IA.");
  });

  test("o rascunho feito sozinho chega com a auditoria dos fundamentos", async () => {
    const prazo = await json(call("/prazos", { method: "POST", json: { processoId, tipo: "Contestação", dias: 15, contagem: "uteis", publicadoEm: "2026-10-29" } }));
    await t.owner`update prazos set confirmado_em = now() where id = ${prazo.id}`;
    ia.respostas["gerar-documento"] = TEXTO;
    ia.respostas["ligar-fatos"] = { fatos: [] };
    ia.respostas["ligar-fundamentos"] = { afirmacoes: [fundamentado, semChave] };
    ia.respostas["conferir-citacao"] = { veredito: "sim", justificativa: "O trecho diz isso." };
    const r = await rascunhoDoPrazo({ db: t.db, ia, log: () => {} }, orgId, prazo.id);
    if (r.situacao !== "pronto") throw new Error(`o rascunho não saiu: ${r.situacao}`);
    const p = await peca(r.pecaId);
    expect(p.texto).toContain("[CONFERIR O FUNDAMENTO: dano moral presumido no atraso]");
    expect([p.verificacao.atual, p.conferencia.atual, p.fundamentos.atual]).toEqual([true, true, true]);
  });

  describe("o portão da revisão", () => {
    const CITA = "O fornecedor responde, nos termos do art. 7.777 do CC.";

    test("a revisão é recusada com citação não verificada sem confirmação; passa depois de confirmar; o registro guarda quem confirmou", async () => {
      const pecaId = await gerar(`# Contestação\n\n${CITA}`);
      const antes = await peca(pecaId);
      expect(antes.aConfirmar).toEqual([{ chave: "dispositivo:CC:art7777", trecho: "art. 7.777 do CC", motivo: expect.any(String), confirmacao: null }]);

      const recusada = await revisar(pecaId);
      expect(recusada.status).toBe(409);
      expect(await recusada.json()).toEqual({ erro: "citacoes_a_confirmar", detalhe: "Confirme, uma a uma, as citações não verificadas antes de marcar como revisada. Falta 1." });

      const conf = await call(`/pecas/${pecaId}/citacoes/confirmar`, { method: "POST", json: { chave: "dispositivo:CC:art7777", trecho: "art. 7.777 do CC" } });
      expect(conf.status).toBe(200);
      const depois = await peca(pecaId);
      expect(depois.aConfirmar[0].confirmacao).toMatchObject({ por: { nome: "Advogada de Teste", oab: "OAB/SC 12.345" }, em: expect.any(String) });

      expect((await revisar(pecaId)).status).toBe(200);
      const revisada = await peca(pecaId);
      expect(revisada.revisoes[0].confirmacoes).toMatchObject([{ chave: "dispositivo:CC:art7777", trecho: "art. 7.777 do CC", por: { nome: "Advogada de Teste", oab: "OAB/SC 12.345" }, em: expect.any(String) }]);
      const [auditoria] = await t.owner<{ detalhes: Record<string, unknown> }[]>`select detalhes from auditoria where organization_id = ${orgId} and acao = 'peca.citacao_confirmada' limit 1`;
      expect(auditoria!.detalhes).toMatchObject({ pecaId, chave: "dispositivo:CC:art7777" });
    });

    test("citação que não está no texto, ou que não é não verificada, não se confirma", async () => {
      const pecaId = await gerar(`# Contestação\n\n${CITA}`);
      expect((await call(`/pecas/${pecaId}/citacoes/confirmar`, { method: "POST", json: { chave: "dispositivo:CC:art1", trecho: "art. 1º do CC" } })).status).toBe(409);
    });

    test("com o texto mudado, a revisão pede a verificação de novo, e a confirmação vale só para a citação que ficou igual", async () => {
      const pecaId = await gerar(`# Contestação\n\n${CITA}`);
      await call(`/pecas/${pecaId}/citacoes/confirmar`, { method: "POST", json: { chave: "dispositivo:CC:art7777", trecho: "art. 7.777 do CC" } });
      await call(`/pecas/${pecaId}`, { method: "PUT", json: { texto: `# Contestação\n\n${CITA}\n\nE o art. 6.666 do CC.` } });
      const velha = await revisar(pecaId);
      expect(velha.status).toBe(409);
      expect(((await velha.json()) as { erro: string }).erro).toBe("verificacao_desatualizada");

      await call(`/pecas/${pecaId}/verificar`, { method: "POST" });
      const p = await peca(pecaId);
      expect(p.aConfirmar.map((c: any) => [c.trecho, c.confirmacao !== null])).toEqual([
        ["art. 7.777 do CC", true],
        ["art. 6.666 do CC", false],
      ]);
      expect((await revisar(pecaId)).status).toBe(409);
    });

    test("texto sem citação revisa sem verificação, como sempre", async () => {
      const m = await json(call("/pecas/manual", { method: "POST", json: { processoId, tipo: "outro", texto: "# Manifestação\n\nTexto sem citação." } }));
      expect((await revisar(m.id)).status).toBe(200);
    });
  });
});
