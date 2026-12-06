/**
 * Mais espécies do BNP no acervo (Fase 8a): controle concentrado do STF, súmulas e
 * OJs do TRT12 e do TJSC, súmulas do TRF4. A chave que a sincronização grava é a
 * mesma que o extrator acha no texto da peça, e a conferência usa o que foi guardado.
 * O BNP aqui é de mentira, com o formato de respostas reais.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { randomUUID } from "node:crypto";
import { extrairCitacoes } from "@decreta/core";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "@decreta/db/testing";
import { verificarCitacoes } from "../src/servicos/acervo.ts";
import { rotuloDoPrecedente, sincronizarPrecedentesDoBnp } from "../src/servicos/radar.ts";

type Bruto = Record<string, unknown>;
/** ADI 4277 (mérito), ADPF 33 (medida cautelar), ADI 7949, OJ 10 do TRT04 e Súmula 5 do TRF3, de 06/12/2026. */
const [ADI_4277, ADPF_33, , OJ_TRT04, SUM_TRF03] = (await Bun.file(new URL("../../../packages/tribunais/test/fixtures/bnp-especies.json", import.meta.url)).json()) as Bruto[];
// O BNP ainda não tem súmula nem OJ do TRT12, do TJSC e do TRF4 (06/12/2026): o formato é o dos outros tribunais regionais.
const SUM_TRT12 = { ...SUM_TRF03, id: "trt12-sum-5", orgao: "TRT12", tese: "Súmula de mentira do TRT12, no formato do BNP." };
const OJ_TJSC = { ...OJ_TRT04, id: "tjsc-oj-3", nr: 3, orgao: "TJSC" };
const SUM_TRF04 = { ...SUM_TRF03, id: "trf04-sum-73", nr: 73, orgao: "TRF04" };

/** O BNP de mentira: uma lista por órgão e espécie; a busca por número procura nela. */
function bnp(listas: Record<string, Bruto[]>) {
  const pedidos: { orgaos: string[]; tipos: string[]; nr?: string }[] = [];
  const fetch = (async (url: string, init?: RequestInit) => {
    if (!String(url).includes("pangeabnp")) throw new Error(`pedido inesperado: ${url}`);
    const { filtro } = JSON.parse(String(init?.body)) as { filtro: { orgaos: string[]; tipos: string[]; nr?: string; pagina: number } };
    pedidos.push({ orgaos: filtro.orgaos, tipos: filtro.tipos, ...(filtro.nr ? { nr: filtro.nr } : {}) });
    const lista = (listas[`${filtro.orgaos[0]}/${filtro.tipos[0]}`] ?? []).filter((p) => !filtro.nr || String(p.nr) === filtro.nr);
    return Response.json({ total: lista.length, resultados: filtro.pagina === 1 ? lista : [] });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, pedidos };
}

const sem = async () => {};

test("o rótulo das chaves novas, montado pelo servidor", () => {
  expect(rotuloDoPrecedente("adi:STF:4277")).toBe("ADI 4277 do STF");
  expect(rotuloDoPrecedente("adpf:STF:33")).toBe("ADPF 33 do STF");
  expect(rotuloDoPrecedente("sumula:TRT12:5")).toBe("Súmula 5 do TRT12");
  expect(rotuloDoPrecedente("oj:TJSC:3")).toBe("OJ 3 do TJSC");
  expect(rotuloDoPrecedente("sumula:TRF4:73")).toBe("Súmula 73 do TRF4");
});

describe.skipIf(!hasTestDatabase)("espécies novas do BNP no acervo", () => {
  let t: TestDatabase;
  // Um escritório qualquer: não é a demonstração.
  const escritorio = randomUUID();

  beforeAll(async () => {
    t = await createTestDatabase();
  }, 120_000);

  afterAll(async () => {
    await t?.drop();
  });

  test("a chave gravada pela sincronização é a que o extrator acha no texto", async () => {
    const f = bnp({ "STF/ADI": [ADI_4277!], "STF/ADPF": [ADPF_33!], "TRT12/SUM": [SUM_TRT12], "TJSC/OJ": [OJ_TJSC], "TRF04/SUM": [SUM_TRF04] });
    expect(await sincronizarPrecedentesDoBnp({ db: t.db, fetch: f.fetch, dormir: sem })).toEqual({ precedentes: 5, novidades: 0 });
    const guardadas = (await t.owner`select chave from acervo_documentos order by chave`).map((d) => d.chave as string);
    const texto = "Como na ADI 4.277/DF e na ADPF nº 33, e conforme a Súmula 5 do TRT-12, a OJ 3 do TJSC e a Súmula 73 do TRF4.";
    const extraidas = extrairCitacoes(texto).map((c) => c.chave);
    expect(extraidas).toEqual(["adi:STF:4277", "adpf:STF:33", "sumula:TRT12:5", "oj:TJSC:3", "sumula:TRF4:73"]);
    expect(guardadas).toEqual(extraidas.toSorted());
  });

  test("conferência no acervo guardado: o mérito é verificado; a cautelar, com ressalva; acórdão e OJ do TST, como antes", async () => {
    const texto =
      "A ADI 4.277, a ADPF 33, a Súmula 5 do TRT12, a OJ 3 do TJSC, a Súmula 73 do TRF4, a ADI 9.999, o REsp 1.737.412/SE e a OJ 394 da SBDI-1.";
    const citacoes = await verificarCitacoes({ db: t.db }, escritorio, texto, { soAcervo: true });
    expect(citacoes.map((c) => [c.chave, c.selo, c.motivo])).toEqual([
      ["adi:STF:4277", "verificada", "STF, ADI 4277: Decisão de mérito."],
      ["adpf:STF:33", "com_ressalva", "STF, ADPF 33: Decisão em medida cautelar. O BNP guarda esta decisão, não a de mérito; confira o andamento no STF."],
      ["sumula:TRT12:5", "verificada", "TRT12, Súmula 5: Vigente."],
      ["oj:TJSC:3", "verificada", "TJSC, OJ 3: Vigente."],
      ["sumula:TRF4:73", "verificada", "TRF4, Súmula 73: Vigente."],
      ["adi:STF:9999", "nao_verificada", "Não está no acervo guardado. Confira na fonte antes de usar."],
      ["precedente:REsp:1737412", "nao_verificada", "Acórdãos ainda não estão no acervo. Confira na fonte antes de usar."],
      ["oj:SBDI-1:394", "nao_verificada", "As súmulas e OJs do TST ainda não estão no acervo. Confira na fonte antes de usar."],
    ]);
    expect(citacoes[0]!.texto).toBe(ADI_4277!.textoEmenta as string);
    expect(citacoes[0]!.fonte).toMatchObject({ nome: "CNJ, Banco Nacional de Precedentes", url: "https://pangeabnp.pdpj.jus.br/pesquisa?orgao=stf&tipo=ADI&nr=4277" });
  });

  test("fora do acervo, a ADC e a OJ regional são buscadas no BNP pela espécie certa e guardadas", async () => {
    const ADC_43 = { ...ADI_4277, id: "stf-adc-43", nr: "43", tipo: "ADC" };
    const OJ_TRT12 = { ...OJ_TRT04, id: "trt12-oj-11", nr: 11, orgao: "TRT12" };
    const f = bnp({ "STF/ADC": [ADC_43], "TRT12/OJ": [OJ_TRT12] });
    const citacoes = await verificarCitacoes({ db: t.db, fetch: f.fetch }, escritorio, "A ADC 43 e a OJ 11 do TRT12; a ADO 1 não está no BNP.");
    expect(f.pedidos).toEqual([
      { orgaos: ["STF"], tipos: ["ADC"], nr: "43" },
      { orgaos: ["TRT12"], tipos: ["OJ"], nr: "11" },
      { orgaos: ["STF"], tipos: ["ADO"], nr: "1" },
    ]);
    expect(citacoes.map((c) => [c.chave, c.selo, c.motivo])).toEqual([
      ["adc:STF:43", "verificada", "STF, ADC 43: Decisão de mérito."],
      ["oj:TRT12:11", "verificada", "TRT12, OJ 11: Vigente."],
      ["ado:STF:1", "nao_verificada", "Não está no Banco Nacional de Precedentes. Confira na fonte antes de usar."],
    ]);
    const guardadas = await t.owner`select chave from acervo_documentos where chave in ('adc:STF:43', 'oj:TRT12:11')`;
    expect(guardadas).toHaveLength(2);
  });
});
