/**
 * Fase 5 da IA que só afirma com fonte: a peça pesquisa a lei antes de escrever.
 * O pedido leva a "Lei recuperada" com o rótulo e o trecho de cada dispositivo, a
 * regra manda citar só dela, e o código sabe que artigos o pedido trazia. Os
 * dados do caso são inventados.
 */
import { describe, expect, test } from "bun:test";
import { MockLanguageModelV4 } from "ai/test";
import { ajustarPeca, CATALOGO, citacoesDoCatalogo, gerarPeca, leiPermitidaNoPedido, proporEstrategia, tipoDePeca, type Ia, type PedidoDePeca } from "../src/index.ts";

const uso = { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } };

/** Guarda o que a IA recebeu: as instruções e o pedido. */
function iaQueGuarda(resposta = "{}") {
  const visto = { instrucoes: "", prompt: "" };
  const guardar = (o: { prompt: { role: string }[] }) => {
    visto.instrucoes = JSON.stringify(o.prompt.filter((m) => m.role === "system"));
    visto.prompt = JSON.stringify(o.prompt.filter((m) => m.role !== "system"));
  };
  const ia: Ia = {
    modelo: () =>
      new MockLanguageModelV4({
        doStream: async (o) => {
          guardar(o);
          return { stream: new ReadableStream({ start: (c) => (c.enqueue({ type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage: uso }), c.close()) }) };
        },
        doGenerate: async (o) => {
          guardar(o);
          return { content: [{ type: "text", text: resposta }], finishReason: { unified: "stop", raw: "stop" }, usage: uso, warnings: [] };
        },
      }),
    transcrever: async () => "",
  };
  return { ia, visto };
}

const LEIS = [
  { chave: "dispositivo:CDC:art14", rotulo: "art. 14 do CDC", texto: "O fornecedor de serviços responde, independentemente da existência de culpa, pela reparação dos danos causados aos consumidores." },
  { chave: "dispositivo:CDC:art6_inc8", rotulo: "art. 6º, VIII, do CDC", texto: "a facilitação da defesa de seus direitos, inclusive com a inversão do ônus da prova." },
];

const PEDIDO: PedidoDePeca = {
  tipo: tipoDePeca("contestacao")!,
  instrucoes: "Rebater o pedido com base no art. 186 do CC.",
  contextoDoProcesso: "## Processo\nA inicial cita o art. 927 do CC.",
  escritorio: { nome: "Escritório de Teste", advogado: "Advogada de Teste", oab: null, cidade: null },
  leis: LEIS,
};

describe("a lei recuperada no pedido da peça", () => {
  test("a lista chega ao pedido com o rótulo e o trecho de cada dispositivo", async () => {
    const { ia, visto } = iaQueGuarda();
    await gerarPeca(ia, PEDIDO).text;
    expect(visto.prompt).toContain("## Lei recuperada");
    expect(visto.prompt).toContain("art. 14 do CDC: O fornecedor de serviços responde");
    expect(visto.prompt).toContain("art. 6º, VIII, do CDC: a facilitação da defesa");
  });

  test("a regra: artigo só da lista, dos autos ou das instruções; sem artigo na lista, a marca, nunca número de memória", async () => {
    const { ia, visto } = iaQueGuarda();
    await gerarPeca(ia, { ...PEDIDO, leis: [] }).text;
    expect(visto.instrucoes).toContain("[CONFERIR A LEI:");
    expect(visto.instrucoes).toContain("Lei recuperada");
    expect(visto.instrucoes).not.toContain("Cite artigos de lei só quando tiver certeza do número");
    // Sem nada recuperado, o pedido diz isso em vez de calar.
    expect(visto.prompt).toContain("Nenhum dispositivo da base de leis");
  });

  test("o trecho longo é cortado: a lei não toma o lugar dos autos", async () => {
    const { ia, visto } = iaQueGuarda();
    await gerarPeca(ia, { ...PEDIDO, leis: [{ chave: "dispositivo:CF:art5", rotulo: "art. 5º da CF", texto: "palavra ".repeat(1_000) }] }).text;
    expect(visto.prompt.length).toBeLessThan(3_000);
  });
});

describe("que artigos o pedido trazia", () => {
  test("a lista recuperada (com o artigo do inciso), o catálogo, os autos, as instruções e o que o sistema escreveu", () => {
    const permitidas = leiPermitidaNoPedido({
      ...PEDIDO,
      prazo: { tipo: "Contestação", fim: "23/11/2026", fundamento: "CPC, art. 335", tempestividade: "Tempestiva, nos termos do art. 219 do CPC." },
      calculos: [{ titulo: "Atualização", memoria: "Juros do art. 406 do CC." }],
      jeito: { estilo: "", teses: "Sempre o art. 373, II, do CPC.", evitar: "" },
      estrategia: { teoria: "", teses: [], provas: [], capitulos: [], perguntas: [{ id: "q1", pergunta: "Qual artigo?", muda: "", resposta: "Use o art. 188 do CC." }] },
    });
    for (const chave of [
      "dispositivo:CDC:art14",
      "dispositivo:CDC:art6_inc8",
      "dispositivo:CDC:art6",
      "dispositivo:CPC:art337",
      "dispositivo:CC:art927",
      "dispositivo:CC:art186",
      "dispositivo:CPC:art335",
      "dispositivo:CPC:art219",
      "dispositivo:CC:art406",
      "dispositivo:CPC:art373_inc2",
      "dispositivo:CC:art188",
    ])
      expect([chave, permitidas.has(chave)]).toEqual([chave, true]);
  });

  test("o que a IA escreveu antes (a tese da estratégia, o briefing, a base legal que ela sugeriu ao prazo) e os modelos não contam como fonte", () => {
    const permitidas = leiPermitidaNoPedido({
      ...PEDIDO,
      leis: [],
      prazo: { tipo: "Contestação", fim: "23/11/2026", fundamento: "CPC, art. 336", fundamentoDaIa: true, briefing: "Base no art. 1.234 do CC." },
      modelos: [{ titulo: "Modelo", tese: null, texto: "Conforme o art. 999 do CPC." }],
      estrategia: { teoria: "", teses: [{ id: "t1", titulo: "Tese", fundamento: "art. 777 do CC", evidencias: [], falta: null }], provas: [], capitulos: [], perguntas: [] },
    });
    for (const chave of ["dispositivo:CC:art1234", "dispositivo:CPC:art336", "dispositivo:CPC:art999", "dispositivo:CC:art777", "dispositivo:CDC:art14"]) expect([chave, permitidas.has(chave)]).toEqual([chave, false]);
  });

  test("os artigos fixos do catálogo são estes: artigo novo no catálogo precisa ser conferido na base de leis antes de entrar aqui", () => {
    // Ainda sem conferência contra a fonte em teste: as fixtures do normas.leg.br (packages/tribunais/test/fixtures) trazem só parte
    // do CPC, nenhum destes artigos, e nada da CLT. Ao gerar a peça, o servidor avisa no log quando um deles não está na base de leis (leiParaPeca).
    expect([...new Set(CATALOGO.flatMap((t) => citacoesDoCatalogo(t.estrutura)))].sort()).toEqual(["dispositivo:CLT:art840_par1", "dispositivo:CPC:art1015", "dispositivo:CPC:art337", "dispositivo:CPC:art523"]);
  });

  test("o catálogo traz os artigos da estrutura na forma da citação", () => {
    expect(citacoesDoCatalogo(tipoDePeca("inicial-trabalhista")!.estrutura)).toEqual(["dispositivo:CLT:art840_par1"]);
    expect(citacoesDoCatalogo(tipoDePeca("agravo-instrumento")!.estrutura)).toEqual(["dispositivo:CPC:art1015"]);
  });
});

describe("a estratégia e o ajuste", () => {
  test("a estratégia pede a questão a fundamentar, sem número de artigo", async () => {
    const { ia, visto } = iaQueGuarda(JSON.stringify({ teoria: "T", teses: [], provas: [], capitulos: [], perguntas: [], recusa: null }));
    await proporEstrategia(ia, { tipo: tipoDePeca("contestacao")!, instrucoes: "", qualificacao: null, fontes: [] });
    expect(visto.instrucoes).toContain("questão jurídica");
    expect(visto.instrucoes).not.toContain("Artigo de lei só com certeza do número");
  });

  test("o ajuste também recebe a lei recuperada e a mesma regra", async () => {
    const { ia, visto } = iaQueGuarda(JSON.stringify({ trocas: [], resumo: "Nada.", recusa: null }));
    await ajustarPeca(ia, { pedido: "Fundamente no CDC", anteriores: [], texto: "Texto.", contextoDoProcesso: "", qualificacao: null, leis: LEIS });
    expect(visto.prompt).toContain("Lei recuperada");
    expect(visto.prompt).toContain("art. 14 do CDC: O fornecedor");
    expect(visto.instrucoes).toContain("[CONFERIR A LEI:");
  });
});
