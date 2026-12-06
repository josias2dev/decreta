/**
 * O modo Jurisprudência do Perguntar com fonte, pela API, com a demonstração
 * e a IA de mentira: a IA busca no acervo, aponta a chave e o trecho de cada
 * citação, e o servidor monta a citação a partir do banco, com o selo, antes
 * de mostrar. A afirmação que o trecho não sustenta vira ressalva.
 */
import { afterAll, beforeAll, describe, expect, setSystemTime, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { acervoDispositivos, acervoDocumentos } from "@decreta/db";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "@decreta/db/testing";
import { armazenamentoEmMemoria } from "@decreta/documentos";
import { createApp } from "../src/app.ts";
import { createAuth } from "../src/auth.ts";
import { criarDemonstracao } from "../src/demonstracao.ts";
import { createLogMailer } from "../src/email.ts";
import { readEnv } from "../src/env.ts";
import { createRotas } from "../src/rotas/index.ts";
import { iaFalsa } from "./ia-falsa.ts";

type Evento = { t: string; [k: string]: any };

const CAPTURA = new Date("2026-10-20T06:00:00Z");
const BNP_302 = "https://pangeabnp.pdpj.jus.br/precedentes?id=stj-sum-302";
const URN_CPC = "urn:lex:br:federal:lei:2015-03-16;13105";
const URL_CPC = `https://normas.leg.br/?urn=${URN_CPC}`;
const ART_1003_PAR5 = "Excetuados os embargos de declaração, o prazo para interpor os recursos e para responder-lhes é de 15 (quinze) dias.";
const ART_219 = "Na contagem de prazo em dias, estabelecido por lei ou pelo juiz, computar-se-ão somente os dias úteis.";
const ART_1003_PAR6 =
  "O recorrente comprovará a ocorrência de feriado local no ato de interposição do recurso, e, se não o fizer, o tribunal determinará a correção do vício formal, ou poderá desconsiderá-lo caso a informação já conste do processo eletrônico.";

describe.skipIf(!hasTestDatabase)("Perguntar no modo Jurisprudência: citação com fonte e selo", () => {
  let t: TestDatabase;
  let app: ReturnType<typeof createApp>;
  let cookie = "";
  const ia = iaFalsa();
  const env = readEnv({ DATABASE_URL: "postgres://unused@localhost/unused", BETTER_AUTH_SECRET: randomBytes(32).toString("hex"), BETTER_AUTH_URL: "http://localhost:8787" });

  const call = (path: string, init: RequestInit & { json?: unknown } = {}) =>
    app.request(`/api/app${path}`, {
      ...init,
      headers: { "content-type": "application/json", origin: env.WEB_ORIGIN, cookie },
      body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    });
  const perguntar = async (texto: string): Promise<Evento[]> => {
    const r = await call("/ia/perguntar", { method: "POST", json: { texto } });
    expect(r.status).toBe(200);
    return (await r.text())
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as Evento);
  };

  beforeAll(async () => {
    setSystemTime(new Date("2026-10-29T09:30:00-03:00"));
    t = await createTestDatabase();
    const auth = createAuth(t.db, env);
    const arquivos = armazenamentoEmMemoria();
    const { organizationId } = await criarDemonstracao(t.db, auth, { hoje: "2026-10-29", senha: "demonstracao-123", arquivos });
    await t.db.insert(acervoDocumentos).values([
      { chave: "sumula:STJ:302", fonte: "cnj_bnp", situacao: "Vigente", cancelado: false, texto: "É abusiva a cláusula contratual de plano de saúde que limita no tempo a internação hospitalar do segurado.", url: BNP_302, hash: "h", capturadoEm: CAPTURA },
      {
        chave: "tema:STJ:952",
        fonte: "stj_dados_abertos",
        situacao: "Trânsito em Julgado",
        cancelado: false,
        texto: "O reajuste de mensalidade de plano de saúde individual ou familiar fundado na mudança de faixa etária do beneficiário é válido desde que haja previsão contratual.",
        url: "https://processo.stj.jus.br/repetitivos/temas_repetitivos/pesquisa.jsp?cod_tema_inicial=952",
        hash: "h",
        capturadoEm: CAPTURA,
      },
    ]);
    // Dois artigos do CPC, com o texto do normas.leg.br: o § 6º do art. 1.003 tem duas redações (a Lei 14.939/2024 mudou).
    const cpc = { sigla: "CPC", urn: URN_CPC, url: URL_CPC, hash: "h", capturadoEm: CAPTURA };
    await t.db.insert(acervoDispositivos).values([
      { ...cpc, chave: "dispositivo:CPC:art1003_par5", dispositivo: "art1003_par5", texto: ART_1003_PAR5, vigenteDesde: "2016-03-18" },
      { ...cpc, chave: "dispositivo:CPC:art219", dispositivo: "art219", texto: ART_219, vigenteDesde: "2016-03-18" },
      { ...cpc, chave: "dispositivo:CPC:art1003_par6", dispositivo: "art1003_par6", texto: "O recorrente comprovará a ocorrência de feriado local no ato de interposição do recurso.", vigenteDesde: "2016-03-18", vigenteAte: "2024-07-29" },
      { ...cpc, chave: "dispositivo:CPC:art1003_par6", dispositivo: "art1003_par6", texto: ART_1003_PAR6, vigenteDesde: "2024-07-30" },
    ]);
    const rotas = createRotas({ db: t.db, auth, ia, arquivos, mailer: createLogMailer(() => {}), telas: "https://decreta.local", captura: { db: t.db, datajudKey: "" }, maxArquivoBytes: 5e6, enfileirar: async () => {}, log: () => {} });
    app = createApp({ db: t.db, env, auth, rotas, log: () => {} });
    const r = await app.request("/api/auth/sign-in/email", { method: "POST", headers: { "content-type": "application/json", origin: env.WEB_ORIGIN }, body: JSON.stringify({ email: "teste@decreta.site", password: "demonstracao-123" }) });
    cookie = r.headers.get("set-cookie")?.split(";")[0] ?? "";
    await app.request("/api/auth/organization/set-active", { method: "POST", headers: { "content-type": "application/json", cookie, origin: env.WEB_ORIGIN }, body: JSON.stringify({ organizationId }) });
  }, 60_000);

  afterAll(async () => {
    setSystemTime();
    await t?.drop();
  });

  test("a IA busca no acervo e cita pela chave; o servidor monta cada citação com o selo, e a que não sustenta a afirmação vira ressalva", async () => {
    ia.respostas.perguntar = ia.respostas.jurisprudencia = [
      { ferramentas: [{ nome: "buscarJurisprudencia", entrada: { busca: "plano de saúde internação" } }] },
      {
        ferramentas: [
          {
            nome: "citar",
            entrada: {
              chave: "sumula:STJ:302",
              trecho: "é abusiva a cláusula contratual de plano de saúde que limita no tempo a internação hospitalar do segurado",
              afirmacao: "O plano não pode limitar o tempo de internação.",
            },
          },
          { nome: "citar", entrada: { chave: "tema:STJ:952", trecho: "é válido desde que haja previsão contratual", afirmacao: "O plano pode negar a cirurgia quando o contrato a exclui." } },
        ],
      },
      "O plano não pode limitar o tempo de internação [1]. A negativa da cirurgia por exclusão contratual não tem apoio no acervo [2].",
    ];
    ia.respostas["conferir-citacao"] = (pedido: string) =>
      pedido.includes("limitar o tempo de internação")
        ? { veredito: "sim", justificativa: "O enunciado diz exatamente isso." }
        : { veredito: "nao", justificativa: "A tese trata de reajuste por faixa etária, não de cobertura de cirurgia." };

    const eventos = await perguntar("O plano de saúde pode limitar a internação ou negar a cirurgia?");
    const resultados = eventos.filter((e) => e.t === "resultado");
    expect(resultados.map((e) => e.nome)).toEqual(["buscarJurisprudencia", "citar", "citar"]);
    expect(resultados[0]!.saida.itens.map((d: { chave: string }) => d.chave)).toEqual(["sumula:STJ:302", "tema:STJ:952"]);

    // As duas citações são conferidas ao mesmo tempo e terminam em qualquer ordem: a ordem é a do número.
    const [primeira, segunda] = resultados.slice(1).map((e) => e.saida).sort((a, b) => a.n - b.n);
    expect(primeira).toEqual({
      n: 1,
      chave: "sumula:STJ:302",
      rotulo: "Súmula 302 do STJ",
      afirmacao: "O plano não pode limitar o tempo de internação.",
      trecho: "é abusiva a cláusula contratual de plano de saúde que limita no tempo a internação hospitalar do segurado",
      literal: true,
      sustenta: "sim",
      selo: "verificada",
      motivo: "Súmula 302 do STJ: Vigente.",
      texto: "É abusiva a cláusula contratual de plano de saúde que limita no tempo a internação hospitalar do segurado.",
      fonte: { nome: "CNJ, Banco Nacional de Precedentes", url: BNP_302, capturadoEm: "2026-10-20T06:00:00.000Z" },
    });
    expect(segunda).toMatchObject({
      n: 2,
      rotulo: "Tema 952 do STJ",
      literal: true,
      sustenta: "nao",
      selo: "com_ressalva",
      motivo: "Tema 952 do STJ: Trânsito em Julgado. O trecho não sustenta a afirmação: a tese trata de reajuste por faixa etária, não de cobertura de cirurgia.",
    });

    // O segundo passo recebeu a afirmação e o trecho, e mais nada da conversa.
    const pedido = JSON.stringify(ia.pedidos["conferir-citacao"]);
    expect(pedido).toContain("O plano pode negar a cirurgia quando o contrato a exclui.");
    expect(pedido).toContain("é válido desde que haja previsão contratual");

    // A IA foi instruída a citar só pela chave, sem escrever número de súmula ou tema.
    const sistema = JSON.stringify((ia.pedidos.jurisprudencia as { role: string }[]).filter((m) => m.role === "system"));
    expect(sistema).toContain("Nunca escreva número de súmula, tema, processo, relator, órgão julgador nem data");

    // A resposta guardada tem as citações como o servidor montou.
    const conversa = (await (await call(`/ia/conversas/${eventos[0]!.conversa.id}`)).json()) as any;
    const guardadas = conversa.mensagens[1].partes.filter((p: { nome?: string }) => p.nome === "citar").map((p: { saida: { selo: string } }) => p.saida.selo);
    expect(guardadas).toEqual(["verificada", "com_ressalva"]);
  });

  test("a triagem (MP-5) diz que é jurisprudência: a conversa já começa com o selo, e a resposta vai no esforço da Jurisprudência desde a primeira rodada", async () => {
    ia.decisao = { escolha: "jurisprudencia", probabilidades: { escritorio: 0.01, jurisprudencia: 0.98, ambos: 0.01 }, confianca: 0.97 };
    ia.respostas.perguntar = ["não devia ser chamado"];
    ia.respostas.jurisprudencia = ["Não achei precedente no acervo sobre isso."];
    const antes = ia.chamadas.length;
    try {
      const eventos = await perguntar("Atraso de voo gera dano moral presumido?");
      expect(eventos[0]).toMatchObject({ t: "inicio", conversa: { modo: "jurisprudencia" } });
      // A triagem e depois a Jurisprudência, sem passar pelo Perguntar.
      expect(ia.chamadas.slice(antes).filter((m) => m !== "titulo-conversa")).toEqual(["triagem-perguntar", "jurisprudencia", "auditar-resposta"]);
      expect(ia.decididos.at(-1)!.estado).toContain("Atraso de voo gera dano moral presumido?");
      const k = (await (await call(`/ia/conversas/${eventos[0]!.conversa.id}`)).json()) as any;
      expect(k.conversa.modo).toBe("jurisprudencia");
    } finally {
      ia.decisao = null;
    }
  });

  test("a triagem diz que é do escritório: a conversa fica sem selo e a resposta fica no Perguntar (o acervo fica de fora: ver packages/ia/test/assistente.test.ts)", async () => {
    ia.decisao = { escolha: "escritorio", probabilidades: { escritorio: 0.99, jurisprudencia: 0.005, ambos: 0.005 }, confianca: 0.98 };
    ia.respostas.perguntar = ia.respostas.jurisprudencia = ["Nada vence hoje."];
    const antes = ia.chamadas.length;
    try {
      const eventos = await perguntar("Vence algo hoje?");
      expect(eventos[0]).toMatchObject({ t: "inicio", conversa: { modo: "pergunte" } });
      expect(ia.chamadas.slice(antes).filter((m) => m !== "titulo-conversa")).toEqual(["triagem-perguntar", "perguntar", "auditar-resposta"]);
    } finally {
      ia.decisao = null;
    }
  });

  test("número que a IA escreveu por conta própria no texto também ganha selo (sem repetir o que já passou por citar)", async () => {
    ia.respostas.perguntar = ia.respostas.jurisprudencia = [
      { ferramentas: [{ nome: "buscarJurisprudencia", entrada: { busca: "plano de saúde internação" } }] },
      { ferramentas: [{ nome: "citar", entrada: { chave: "sumula:STJ:302", trecho: "limita no tempo a internação hospitalar do segurado", afirmacao: "O plano não pode limitar o tempo de internação." } }] },
      "A Súmula 302 do STJ vale aqui [1]. O Tema 952 do STJ trata de outra coisa, e a Súmula 9999 do STJ eu não conferi.",
    ];
    ia.respostas["conferir-citacao"] = { veredito: "sim", justificativa: "Diz isso." };

    const eventos = await perguntar("Posso citar súmulas sobre internação?");
    const citacoes = eventos.filter((e) => e.t === "citacoes");
    expect(citacoes).toHaveLength(1);
    expect(citacoes[0]!.itens.map((c: Record<string, unknown>) => [c.chave, c.trecho, c.selo, c.motivo])).toEqual([
      ["tema:STJ:952", "Tema 952 do STJ", "verificada", "STJ, Tema 952: Trânsito em Julgado."],
      ["sumula:STJ:9999", "Súmula 9999 do STJ", "nao_verificada", "Não está no acervo guardado. Confira na fonte antes de usar."],
    ]);
    // Chega antes do fim, e fica guardado com a resposta.
    expect(eventos.findIndex((e) => e.t === "citacoes")).toBeLessThan(eventos.findIndex((e) => e.t === "fim"));
    const conversa = (await (await call(`/ia/conversas/${eventos[0]!.conversa.id}`)).json()) as any;
    const parte = conversa.mensagens[1].partes.find((p: { tipo: string }) => p.tipo === "citacoes");
    expect(parte.itens.map((c: { selo: string }) => c.selo)).toEqual(["verificada", "nao_verificada"]);
  });

  test("lei pela chave: buscarLei e citar; o rótulo, a redação e o selo vêm do acervo, e o artigo digitado fora de citar também ganha selo", async () => {
    ia.respostas.perguntar = ia.respostas.jurisprudencia = [
      { ferramentas: [{ nome: "buscarLei", entrada: { busca: "prazo interpor recursos", lei: "CPC" } }] },
      {
        ferramentas: [
          { nome: "citar", entrada: { chave: "dispositivo:CPC:art1003_par5", trecho: "o prazo para interpor os recursos e para responder-lhes é de 15 (quinze) dias", afirmacao: "O prazo para apelar é de 15 dias." } },
          { nome: "citar", entrada: { chave: "dispositivo:CPC:art1003_par5", trecho: "o prazo para apelar é sempre de trinta dias corridos", afirmacao: "O prazo é de 30 dias corridos." } },
        ],
      },
      "O prazo para apelar é de 15 dias [1], contados em dias úteis (art. 219 do CPC).",
    ];
    ia.respostas["conferir-citacao"] = { veredito: "sim", justificativa: "Diz isso." };

    const eventos = await perguntar("Qual é o prazo para apelar?");
    const resultados = eventos.filter((e) => e.t === "resultado");
    expect(resultados.map((e) => e.nome)).toEqual(["buscarLei", "citar", "citar"]);
    expect(resultados[0]!.saida.itens.map((d: { chave: string; rotulo: string }) => [d.chave, d.rotulo])).toContainEqual(["dispositivo:CPC:art1003_par5", "art. 1.003, § 5º, do CPC"]);

    const [certa, errada] = resultados.slice(1).map((e) => e.saida).sort((a, b) => a.n - b.n);
    expect(certa).toMatchObject({
      n: 1,
      chave: "dispositivo:CPC:art1003_par5",
      rotulo: "art. 1.003, § 5º, do CPC",
      literal: true,
      sustenta: "sim",
      selo: "verificada",
      texto: ART_1003_PAR5,
      fonte: { url: URL_CPC, capturadoEm: CAPTURA.toISOString() },
    });
    // O trecho que não está na lei não chega ao segundo passo: ressalva, com a redação guardada ao lado.
    expect(errada).toMatchObject({ n: 2, literal: false, sustenta: null, selo: "com_ressalva", texto: ART_1003_PAR5 });
    expect(errada.motivo).toContain("O trecho citado não está no texto guardado");

    const itens = eventos.find((e) => e.t === "citacoes")!.itens as { chave: string; selo: string }[];
    expect(itens.map((c) => [c.chave, c.selo])).toEqual([["dispositivo:CPC:art219", "verificada"]]);
    // A conversa vira de jurisprudência (pesquisa jurídica) quando a resposta vai ao acervo de leis.
    const k = (await (await call(`/ia/conversas/${eventos[0]!.conversa.id}`)).json()) as any;
    expect(k.conversa.modo).toBe("jurisprudencia");
  });

  test("o selo da lei citada segue a verificação de sempre: a redação que mudou aparece no motivo", async () => {
    ia.respostas.perguntar = ia.respostas.jurisprudencia = [
      { ferramentas: [{ nome: "buscarLei", entrada: { busca: "feriado local recurso" } }] },
      { ferramentas: [{ nome: "citar", entrada: { chave: "dispositivo:CPC:art1003_par6", trecho: "O recorrente comprovará a ocorrência de feriado local no ato de interposição do recurso", afirmacao: "O feriado local se comprova no recurso." } }] },
      "O feriado local se comprova ao recorrer [1].",
    ];
    ia.respostas["conferir-citacao"] = { veredito: "sim", justificativa: "Diz isso." };
    const eventos = await perguntar("Como comprovar feriado local no recurso?");
    const citar = eventos.find((e) => e.t === "resultado" && e.nome === "citar")!.saida;
    expect(citar).toMatchObject({ rotulo: "art. 1.003, § 6º, do CPC", texto: ART_1003_PAR6, literal: true });
    expect(citar.motivo).toContain("A redação atual vale desde 30/07/2024; a anterior valeu de 18/03/2016 a 29/07/2024.");
  });

  test("chave de lei que não veio de buscarLei não vira citação", async () => {
    ia.respostas.perguntar = ia.respostas.jurisprudencia = [
      { ferramentas: [{ nome: "citar", entrada: { chave: "dispositivo:CPC:art1003_par5", trecho: "o prazo para interpor os recursos e para responder-lhes é de 15 (quinze) dias", afirmacao: "O prazo para apelar é de 15 dias." } }] },
      "O prazo é de 15 dias [1].",
    ];
    const eventos = await perguntar("E sem buscar a lei?");
    const citar = eventos.find((e) => e.t === "resultado" && e.nome === "citar")!;
    expect(citar.saida).toBeUndefined();
    expect(String(citar.erro)).toContain("não veio de buscarLei nesta resposta");
  });

  test("chave que não veio da busca não vira citação, e o [n] que ficou no texto sai como não verificada", async () => {
    ia.respostas.perguntar = ia.respostas.jurisprudencia = [
      // Sem buscar antes: a chave é bem formada, mas veio da cabeça do modelo.
      { ferramentas: [{ nome: "citar", entrada: { chave: "sumula:STJ:302", trecho: "limita no tempo a internação hospitalar do segurado", afirmacao: "O plano não pode limitar o tempo de internação." } }] },
      "O plano não pode limitar a internação [1], e há precedente para a cirurgia [2].",
    ];
    const eventos = await perguntar("E sem buscar?");
    const citar = eventos.find((e) => e.t === "resultado" && e.nome === "citar")!;
    expect(citar.saida).toBeUndefined();
    expect(String(citar.erro)).toContain("não veio de buscarJurisprudencia nesta resposta");
    const itens = eventos.find((e) => e.t === "citacoes")!.itens as { chave: string; trecho: string; selo: string; motivo: string }[];
    expect(itens.map((c) => [c.chave, c.trecho, c.selo])).toEqual([
      ["citacao:1", "[1]", "nao_verificada"],
      ["citacao:2", "[2]", "nao_verificada"],
    ]);
    expect(itens[0]!.motivo).toBe("A resposta remete a [1], mas nenhuma citação com esse número foi conferida. Confira antes de usar.");
  });

  describe("a auditoria da resposta (fase 4)", () => {
    const RESPOSTA = "O plano não pode limitar o tempo de internação [1]. O plano também deve cobrir a cirurgia [3]. O consumidor tem direito à inversão do ônus da prova.";
    const roteiro = () => [
      { ferramentas: [{ nome: "buscarJurisprudencia", entrada: { busca: "plano de saúde internação" } }] },
      { ferramentas: [{ nome: "citar", entrada: { chave: "sumula:STJ:302", trecho: "limita no tempo a internação hospitalar do segurado", afirmacao: "O plano não pode limitar o tempo de internação." } }] },
      RESPOSTA,
    ];

    test("afirmação sem [n] válido entra no bloco fixo, que chega depois da resposta e fica gravado com ela; o passo recebe só a resposta e as citações", async () => {
      ia.respostas.perguntar = ia.respostas.jurisprudencia = roteiro();
      ia.respostas["conferir-citacao"] = { veredito: "sim", justificativa: "Diz isso." };
      ia.respostas["auditar-resposta"] = {
        afirmacoes: [
          { frase: "O plano não pode limitar o tempo de internação [1].", citacoes: [1] },
          { frase: "O plano também deve cobrir a cirurgia [3].", citacoes: [3] },
          { frase: "O consumidor tem direito à inversão do ônus da prova.", citacoes: [] },
        ],
      };
      try {
        const eventos = await perguntar("O plano pode limitar a internação?");
        const bloco = "**Sem fonte conferida: confira antes de usar**\n- O plano também deve cobrir a cirurgia [3].\n- O consumidor tem direito à inversão do ônus da prova.";
        const textos = eventos.filter((e) => e.t === "texto").map((e) => e.v as string);
        expect(textos.at(-1)).toBe(`\n\n${bloco}`);
        // Depois da resposta inteira e antes do fim.
        expect(eventos.findIndex((e) => e.t === "texto" && e.v === `\n\n${bloco}`)).toBeLessThan(eventos.findIndex((e) => e.t === "fim"));
        const k = (await (await call(`/ia/conversas/${eventos[0]!.conversa.id}`)).json()) as any;
        expect(k.mensagens[1].texto).toBe(`${RESPOSTA}\n\n${bloco}`);
        expect(k.mensagens[1].partes.at(-1)).toEqual({ tipo: "texto", texto: bloco });
        const pedido = JSON.stringify(ia.pedidos["auditar-resposta"]);
        expect(pedido).toContain("O plano também deve cobrir a cirurgia [3].");
        expect(pedido).toContain("[1] Súmula 302 do STJ");
        expect(pedido).not.toContain("O plano pode limitar a internação?");
      } finally {
        delete ia.respostas["auditar-resposta"];
      }
    });

    test("o passo que falha deixa o aviso, nunca a resposta lisa", async () => {
      ia.respostas.perguntar = ia.respostas.jurisprudencia = roteiro();
      ia.respostas["conferir-citacao"] = { veredito: "sim", justificativa: "Diz isso." };
      ia.respostas["auditar-resposta"] = () => {
        throw new Error("o gateway caiu");
      };
      try {
        const eventos = await perguntar("E a cirurgia?");
        const aviso = "[Não deu para conferir as afirmações agora. Confira as afirmações jurídicas antes de usar.]";
        expect(eventos.filter((e) => e.t === "texto").at(-1)!.v).toBe(`\n\n${aviso}`);
        const k = (await (await call(`/ia/conversas/${eventos[0]!.conversa.id}`)).json()) as any;
        expect(k.mensagens[1].texto.endsWith(aviso)).toBe(true);
      } finally {
        delete ia.respostas["auditar-resposta"];
      }
    });

    test("sem afirmação jurídica, a resposta sai como veio", async () => {
      ia.respostas.perguntar = ia.respostas.jurisprudencia = ["Nada vence hoje."];
      const eventos = await perguntar("Vence algo hoje?");
      expect(eventos.filter((e) => e.t === "texto").map((e) => e.v).join("")).toBe("Nada vence hoje.");
    });
  });
});
