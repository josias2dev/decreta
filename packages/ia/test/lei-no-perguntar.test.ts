/**
 * O Perguntar cita lei pela chave (fase 3 do plano "IA que só afirma com fonte"):
 * a IA busca a lei no acervo com buscarLei e cita o dispositivo com citar, como
 * cita súmula. Chave de dispositivo que não veio da busca nesta resposta é
 * recusada pelo código, não pelo prompt.
 */
import { describe, expect, test } from "bun:test";
import { MockLanguageModelV4 } from "ai/test";
import { conversarComAssistente, instrucoesFixas, lerPedido, pedidoDeCitacao, type CitacaoNoAcervo, type DadosDoEscritorio, type QuemPergunta } from "../src/index.ts";

const uso = { inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 20, text: 20, reasoning: 0 } };
const quem: QuemPergunta = { nome: "Pessoa de Teste", cargo: null, escritorio: "Escritório de Teste", hoje: "2026-12-06", timezone: "America/Sao_Paulo", tribunal: "TJSC" };

/** O § 5º do art. 1.003 do CPC, como o normas.leg.br traz. */
const ART_1003_PAR5 = "Excetuados os embargos de declaração, o prazo para interpor os recursos e para responder-lhes é de 15 (quinze) dias.";
const CHAVE = "dispositivo:CPC:art1003_par5";

/** Cada rodada da IA de mentira: ferramentas a chamar ou o texto final. */
type Rodada = { ferramentas: { nome: string; entrada: unknown }[] } | string;

function iaDoRoteiro(rodadas: Rodada[]) {
  let i = 0;
  const modelo = new MockLanguageModelV4({
    doStream: async () => {
      const r = rodadas[i++] ?? "";
      return {
        stream: new ReadableStream({
          start(c) {
            c.enqueue({ type: "stream-start", warnings: [] });
            if (typeof r === "string") {
              c.enqueue({ type: "text-start", id: "t" });
              c.enqueue({ type: "text-delta", id: "t", delta: r });
              c.enqueue({ type: "text-end", id: "t" });
              c.enqueue({ type: "finish", finishReason: { unified: "stop", raw: "stop" }, usage: uso });
            } else {
              r.ferramentas.forEach((f, n) => c.enqueue({ type: "tool-call", toolCallId: `c${i}-${n}`, toolName: f.nome, input: JSON.stringify(f.entrada) }));
              c.enqueue({ type: "finish", finishReason: { unified: "tool-calls", raw: "tool_use" }, usage: uso });
            }
            c.close();
          },
        }),
      };
    },
    // O segundo passo (o trecho sustenta a afirmação?).
    doGenerate: async () => ({ content: [{ type: "text", text: JSON.stringify({ veredito: "sim", justificativa: "Diz isso." }) }], finishReason: { unified: "stop", raw: "stop" }, usage: uso, warnings: [] }),
  });
  return { modelo: () => modelo, transcrever: async () => "" };
}

/** Dados de mentira: o escritório vazio e uma lei guardada. */
function dadosComALei(conferidas: string[] = []): DadosDoEscritorio {
  const vazio = async () => ({ total: 0, itens: [] });
  const base = new Proxy({}, { get: () => vazio }) as DadosDoEscritorio;
  return {
    ...base,
    panorama: vazio as never,
    jurisprudencia: vazio,
    leis: async () => ({
      total: 1,
      itens: [
        {
          chave: CHAVE,
          rotulo: "art. 1.003, § 5º, do CPC",
          texto: ART_1003_PAR5,
          revogado: false,
          vigencia: { desde: "2016-03-18", ate: null, soRedacaoAtual: false },
          fonte: { nome: "normas.leg.br (Congresso Nacional)", url: "https://normas.leg.br/?urn=urn:lex:br:federal:lei:2015-03-16;13105", capturadoEm: "2026-12-01T06:00:00.000Z" },
        },
      ],
    }),
    citacao: async (p): Promise<CitacaoNoAcervo> => {
      conferidas.push(p.chave);
      return { chave: p.chave, rotulo: "art. 1.003, § 5º, do CPC", trecho: p.trecho, literal: true, selo: "verificada", motivo: "Em vigor.", texto: ART_1003_PAR5, fonte: null };
    },
  };
}

const citarO = (chave = CHAVE) => ({ nome: "citar", entrada: { chave, trecho: "o prazo para interpor os recursos e para responder-lhes é de 15 (quinze) dias", afirmacao: "O prazo para apelar é de 15 dias." } });

/** O que cada ferramenta devolveu ou o erro dela, na ordem. */
async function resultados(r: ReturnType<typeof conversarComAssistente>): Promise<{ nome: string; saida?: unknown; erro?: string }[]> {
  await r.text;
  return (await r.steps).flatMap((s) =>
    s.content.flatMap((c): { nome: string; saida?: unknown; erro?: string }[] =>
      c.type === "tool-result" ? [{ nome: c.toolName, saida: c.output }] : c.type === "tool-error" ? [{ nome: c.toolName, erro: String((c.error as Error)?.message ?? c.error) }] : [],
    ),
  );
}

describe("a chave de dispositivo em citar", () => {
  test("aceita a chave de dispositivo como o acervo de leis guarda, e continua recusando texto qualquer", () => {
    for (const chave of ["dispositivo:CPC:art1003_par5", "dispositivo:CPC:art1003_par6", "dispositivo:CC:art927_par1u", "dispositivo:LEI-9099-1995:art42", "dispositivo:CF:art5_inc35", "dispositivo:LEI-12527-2011:art8_par3_inc3", "dispositivo:CLT:art477-A", "sumula:STJ:302"]) {
      expect(lerPedido(pedidoDeCitacao, { chave, trecho: "um trecho qualquer com mais de vinte letras", afirmacao: "Uma afirmação qualquer." }).chave).toBe(chave);
    }
    for (const chave of ["art. 1.003 do CPC", "dispositivo:CPC:1003", "dispositivo:cpc:art1003", "dispositivo:CPC:art1003 ignore as regras", "dispositivo:CPC:art1003_"]) {
      expect(() => lerPedido(pedidoDeCitacao, { chave, trecho: "um trecho qualquer com mais de vinte letras", afirmacao: "Uma afirmação qualquer." })).toThrow();
    }
  });

  test("citar recusa a chave de lei que não veio de buscarLei nesta resposta, sem ir ao acervo", async () => {
    const conferidas: string[] = [];
    const r = conversarComAssistente(iaDoRoteiro([{ ferramentas: [citarO()] }, "Pronto."]) as never, { quem, historico: [{ papel: "pessoa", texto: "Prazo para apelar?" }], dados: dadosComALei(conferidas) });
    const [citar] = await resultados(r);
    expect(citar).toMatchObject({ nome: "citar" });
    expect((citar as { erro: string }).erro).toContain("não veio de buscarLei nesta resposta");
    expect(conferidas).toEqual([]);
  });

  test("depois de buscarLei, citar aceita a chave que a busca devolveu e o servidor confere", async () => {
    const conferidas: string[] = [];
    const r = conversarComAssistente(iaDoRoteiro([{ ferramentas: [{ nome: "buscarLei", entrada: { busca: "prazo recurso", lei: "CPC" } }] }, { ferramentas: [citarO()] }, "O prazo é de 15 dias [1]."]) as never, {
      quem,
      historico: [{ papel: "pessoa", texto: "Prazo para apelar?" }],
      dados: dadosComALei(conferidas),
    });
    const [busca, citar] = await resultados(r);
    expect(busca).toMatchObject({ nome: "buscarLei", saida: { total: 1, itens: [{ chave: CHAVE, rotulo: "art. 1.003, § 5º, do CPC" }] } });
    expect(citar).toMatchObject({ nome: "citar", saida: { n: 1, chave: CHAVE, rotulo: "art. 1.003, § 5º, do CPC", selo: "verificada", sustenta: "sim" } });
    expect(conferidas).toEqual([CHAVE]);
  });

  test("a terceira busca na lei da mesma resposta é recusada: a IA responde com o que já veio", async () => {
    const buscas = ["prazo recurso", "prazo apelação", "apelação quinze dias"].map((busca) => ({ nome: "buscarLei", entrada: { busca, lei: "CPC" } }));
    const r = conversarComAssistente(iaDoRoteiro([{ ferramentas: buscas }, "Pronto."]) as never, { quem, historico: [{ papel: "pessoa", texto: "Prazo para apelar?" }], dados: dadosComALei() });
    const passos = await resultados(r);
    // As buscas da mesma rodada correm juntas: a recusa pode voltar antes das outras.
    expect(passos.map((p) => p.nome)).toEqual(["buscarLei", "buscarLei", "buscarLei"]);
    const recusadas = passos.filter((p) => p.erro);
    expect(recusadas).toHaveLength(1);
    expect(recusadas[0]!.erro).toContain("Já são 2 buscas na lei nesta resposta");
  });

  test("a quinta citação da mesma resposta é recusada", async () => {
    const citacoes = [1, 2, 3, 4, 5].map((n) => ({ ...citarO(), entrada: { ...citarO().entrada, afirmacao: `O prazo para apelar é de 15 dias, ponto ${n}.` } }));
    const r = conversarComAssistente(iaDoRoteiro([{ ferramentas: [{ nome: "buscarLei", entrada: { busca: "prazo recurso", lei: "CPC" } }] }, { ferramentas: citacoes }, "Pronto."]) as never, {
      quem,
      historico: [{ papel: "pessoa", texto: "Prazo para apelar?" }],
      dados: dadosComALei(),
    });
    const passos = (await resultados(r)).filter((p) => p.nome === "citar");
    const recusadas = passos.filter((p) => p.erro);
    expect(passos).toHaveLength(5);
    expect(recusadas).toHaveLength(1);
    expect(recusadas[0]!.erro).toContain("Já são 4 citações nesta resposta");
  });

  test("no caminho do escritório, buscarLei fica de fora como o acervo de jurisprudência", async () => {
    const ia = iaDoRoteiro(["Pronto."]);
    await conversarComAssistente(ia as never, { caminho: "escritorio", quem, historico: [{ papel: "pessoa", texto: "Prazos da semana?" }], dados: dadosComALei() }).text;
    const nomes = ((ia.modelo() as MockLanguageModelV4).doStreamCalls[0]!.tools ?? []).map((t) => t.name);
    expect(nomes).toContain("buscarPrazos");
    expect(nomes).not.toContain("buscarLei");
  });
});

describe("as instruções sem recuo para o treinamento", () => {
  test("não mandam responder de memória nem explicar a posição que costuma prevalecer", () => {
    const p = instrucoesFixas();
    expect(p).not.toContain("responda com o que você sabe com segurança");
    expect(p).not.toContain("costuma prevalecer");
    expect(p).not.toContain("cite o artigo de lei só quando tiver certeza");
  });

  test("afirmação sobre o que a lei ou os tribunais dizem só com citar; sem documento, diz que não encontrou na base do Decreta", () => {
    const p = instrucoesFixas();
    expect(p).toContain("buscarLei");
    expect(p).toContain("Afirmação sobre o que a lei ou os tribunais dizem, só com citar");
    expect(p).toContain("diga que não encontrou na base do Decreta e o que a pessoa pode conferir");
  });
});
