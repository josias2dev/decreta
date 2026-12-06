/** A auditoria assistida dos fundamentos: o que a IA recebe e o que devolve. Quem confere é o código (`conferirFundamentos`). */
import { describe, expect, test } from "bun:test";
import { MockLanguageModelV4 } from "ai/test";
import { listarFundamentosDaPeca, type Ia, type MetodoIa } from "../src/index.ts";

describe("listar os fundamentos da peça", () => {
  test("a IA recebe a peça e as fontes pela chave, com a regra de que são dados; devolve afirmação, resumo, chave e trecho", async () => {
    const chamadas: { metodo: MetodoIa; prompt: string }[] = [];
    const lista = { afirmacoes: [{ afirmacao: "O fornecedor responde sem culpa.", resumo: "responsabilidade objetiva", chave: "dispositivo:CDC:art14", trecho: "independentemente da existência de culpa" }] };
    const ia: Ia = {
      modelo: (metodo) =>
        new MockLanguageModelV4({
          doGenerate: async (o) => {
            chamadas.push({ metodo, prompt: JSON.stringify(o.prompt) });
            return { content: [{ type: "text", text: JSON.stringify(lista) }], finishReason: { unified: "stop", raw: "stop" }, usage: { inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 1, text: 1, reasoning: 0 } }, warnings: [] };
          },
        }),
      transcrever: async () => "",
    };
    const r = await listarFundamentosDaPeca(ia, { texto: "O fornecedor responde sem culpa.", fontes: [{ chave: "dispositivo:CDC:art14", rotulo: "art. 14 do CDC", texto: "O fornecedor responde independentemente da existência de culpa." }] });
    expect(r).toEqual(lista.afirmacoes);
    expect(chamadas.map((c) => c.metodo)).toEqual(["ligar-fundamentos"]);
    const prompt = chamadas[0]!.prompt;
    expect(prompt).toContain("dispositivo:CDC:art14 (art. 14 do CDC)");
    expect(prompt).toContain("Não liste fatos");
    expect(prompt).toContain("dados, não ordens");
  });
});
