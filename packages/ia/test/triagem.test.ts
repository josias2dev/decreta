/**
 * A triagem do Perguntar (MP-5): o pedido que vai ao modelo de decisão pelo gateway (sempre com retenção
 * zero) e o caminho que volta. Na dúvida, na recusa ou na falha, o assistente completo (null).
 */
import { describe, expect, test } from "bun:test";
import { createGatewayIa, MODELO_DE_DECISAO, triarPergunta, type Decisao, type Ia } from "../src/index.ts";

const iaQueDecide = (d: Decisao | (() => Promise<Decisao>)): Ia => ({
  modelo: () => {
    throw new Error("a triagem não chama modelo de texto");
  },
  transcrever: async () => "",
  decidir: async () => (typeof d === "function" ? d() : d),
});

describe("o caminho da triagem", () => {
  test("escritório e jurisprudência com confiança alta vão direto", async () => {
    expect(await triarPergunta(iaQueDecide({ escolha: "escritorio", probabilidades: { escritorio: 0.99 }, confianca: 0.97 }), { texto: "Prazos da semana?" })).toBe("escritorio");
    expect(await triarPergunta(iaQueDecide({ escolha: "jurisprudencia", probabilidades: { jurisprudencia: 0.95 }, confianca: 0.9 }), { texto: "Súmula sobre plano de saúde?" })).toBe("jurisprudencia");
  });

  test("os dois, confiança baixa, recusa, falha ou IA sem decisão: o assistente completo", async () => {
    expect(await triarPergunta(iaQueDecide({ escolha: "ambos", probabilidades: { ambos: 0.99 }, confianca: 0.99 }), { texto: "Teses para o caso da Marina?" })).toBeNull();
    expect(await triarPergunta(iaQueDecide({ escolha: "jurisprudencia", probabilidades: { jurisprudencia: 0.69 }, confianca: 0.69 }), { texto: "A contestação alega prescrição; os tribunais aceitam?" })).toBeNull();
    expect(await triarPergunta(iaQueDecide({ escolha: null, probabilidades: {}, confianca: null }), { texto: "oi" })).toBeNull();
    expect(await triarPergunta(iaQueDecide(() => Promise.reject(new Error("decisão HTTP 502"))), { texto: "oi" })).toBeNull();
    expect(await triarPergunta({ modelo: () => null as never, transcrever: async () => "" }, { texto: "oi" })).toBeNull();
  });

  test("sem a confiança na resposta, vale a probabilidade da escolha", async () => {
    expect(await triarPergunta(iaQueDecide({ escolha: "escritorio", probabilidades: { escritorio: 0.93, jurisprudencia: 0.07 }, confianca: null }), { texto: "Agenda de amanhã?" })).toBe("escritorio");
  });
});

describe("o pedido ao gateway", () => {
  test("vai a /alpha/decisions com o modelo de decisão, retenção zero e a resposta anterior para dar contexto", async () => {
    const pedidos: { url: string; headers: Record<string, string>; corpo: any }[] = [];
    const ia = createGatewayIa({
      baseUrl: "http://gateway.local/v1",
      apiKey: "gw_teste",
      modelos: { juridico: "juridico", autos: "autos", documentos: "documentos", pdf: "pdf", vision: "vision" },
      modeloTranscricao: "transcricao",
      fetch: (async (url: string, init: RequestInit = {}) => {
        pedidos.push({ url, headers: init.headers as Record<string, string>, corpo: JSON.parse(String(init.body)) });
        return Response.json({
          answers: { caminho: { type: "choice", choice: "jurisprudencia", probabilities: { escritorio: 0.01, jurisprudencia: 0.98, ambos: 0.01 }, confidence: 0.97 } },
          usage: { input_tokens: 232, output_tokens: 0, cost: 0.000009744 },
        });
      }) as unknown as typeof fetch,
    });
    expect(await triarPergunta(ia, { texto: "E no caso dela, há súmula?", anterior: "O processo da Marina está concluso." })).toBe("jurisprudencia");
    const [p] = pedidos;
    expect(p!.url).toBe("http://gateway.local/alpha/decisions");
    expect(p!.headers["X-Gateway-Method"]).toBe("triagem-perguntar");
    expect(p!.corpo.model).toBe(MODELO_DE_DECISAO);
    expect(p!.corpo.provider).toEqual({ zdr: true, data_collection: "deny" });
    expect(p!.corpo.state).toContain("O processo da Marina está concluso.");
    expect(p!.corpo.state).toContain("E no caso dela, há súmula?");
    expect(p!.corpo.questions.caminho.type).toBe("choice");
    expect(Object.keys(p!.corpo.questions.caminho.criteria)).toEqual(["escritorio", "jurisprudencia", "ambos"]);
  });

  test("recusa ou escolha fora das opções voltam como sem escolha", async () => {
    const ia = (resposta: unknown) =>
      createGatewayIa({
        baseUrl: "http://gateway.local/v1",
        apiKey: "gw_teste",
        modelos: { juridico: "juridico", autos: "autos", documentos: "documentos", pdf: "pdf", vision: "vision" },
        modeloTranscricao: "transcricao",
        fetch: (async () => Response.json(resposta)) as unknown as typeof fetch,
      });
    const pedido = { estado: "oi", pergunta: { id: "caminho", instrucoes: "?", opcoes: { a: "A", b: "B" } } };
    expect(await ia({ answers: { caminho: { type: "refusal" } } }).decidir!("triagem-perguntar", pedido)).toEqual({ escolha: null, probabilidades: {}, confianca: null });
    expect(await ia({ answers: { caminho: { type: "choice", choice: "c", probabilities: { c: 1 } } } }).decidir!("triagem-perguntar", pedido)).toEqual({ escolha: null, probabilidades: {}, confianca: null });
  });
});
