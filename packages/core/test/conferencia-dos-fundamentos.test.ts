/**
 * A auditoria assistida dos fundamentos: a IA lista cada afirmação jurídica da
 * peça e a chave que a sustenta; o código confere a chave, o trecho e o veredito
 * da sustentação, e marca no texto o que não tem fundamento.
 */
import { describe, expect, test } from "bun:test";
import { aSustentar, citacoesAConfirmar, conferirFundamentos, estadoDaConferencia, marcasDeFundamento, type FonteDoFundamento, type FundamentoListado } from "../src/conferencia-dos-fundamentos.ts";

const CDC: FonteDoFundamento = { chave: "dispositivo:CDC:art14", rotulo: "art. 14 do CDC", texto: "O fornecedor de serviços responde, independentemente da existência de culpa, pela reparação dos danos causados aos consumidores." };
const fontes = [CDC];
/** O mesmo `ehLiteral` da API, simplificado: caixa e espaços. */
const literal = (texto: string, trecho: string) => texto.toLowerCase().replace(/\s+/g, " ").includes(trecho.toLowerCase().replace(/\s+/g, " ").trim());

const TEXTO = ["## Do direito", "O fornecedor responde sem culpa pelo defeito do serviço. Além disso, o dano moral é presumido no atraso de voo.", "Requer a procedência."].join("\n\n");
const listado = (afirmacao: string, chave: string | null, trecho: string | null, resumo = "resumo da tese"): FundamentoListado => ({ afirmacao, resumo, chave, trecho });
const RESPONDE = "O fornecedor responde sem culpa pelo defeito do serviço.";
const PRESUMIDO = "o dano moral é presumido no atraso de voo.";

describe("a auditoria dos fundamentos", () => {
  test("afirmação sem chave recebe a marca logo depois da frase, com o resumo", () => {
    const r = conferirFundamentos({ texto: TEXTO, fontes, listados: [listado(PRESUMIDO, null, null, "dano moral presumido no atraso")], ehLiteral: literal, vereditos: new Map() });
    expect(r.texto).toContain("no atraso de voo. [CONFERIR O FUNDAMENTO: dano moral presumido no atraso]\n\nRequer");
    expect(r.fundamentos).toEqual([expect.objectContaining({ situacao: "a_conferir", chave: null, motivo: "Sem fonte na base do Decreta." })]);
    expect(r.resumo).toEqual({ fundamentados: 0, comRessalva: 0, aConferir: 1, semVeredito: 0 });
  });

  test("chave inventada ou fora do que a peça recuperou não passa", () => {
    const r = conferirFundamentos({ texto: TEXTO, fontes, listados: [listado(RESPONDE, "dispositivo:CDC:art999", CDC.texto.slice(0, 60))], ehLiteral: literal, vereditos: new Map() });
    expect(r.fundamentos[0]).toMatchObject({ situacao: "a_conferir", motivo: "A IA apontou uma fonte que a peça não recuperou." });
    expect(r.texto).toContain("defeito do serviço. [CONFERIR O FUNDAMENTO: resumo da tese]");
    expect(aSustentar({ texto: TEXTO, fontes, listados: [listado(RESPONDE, "dispositivo:CDC:art999", "x")], ehLiteral: literal })).toEqual([]);
  });

  test("trecho que não está no texto guardado não passa", () => {
    const r = conferirFundamentos({ texto: TEXTO, fontes, listados: [listado(RESPONDE, CDC.chave, "O fornecedor responde sempre, sem exceção.")], ehLiteral: literal, vereditos: new Map() });
    expect(r.fundamentos[0]).toMatchObject({ situacao: "a_conferir", motivo: "O trecho citado não está no texto de art. 14 do CDC." });
    expect(r.texto).toContain("[CONFERIR O FUNDAMENTO");
  });

  test("chave e trecho certos vão à sustentação; o veredito decide", () => {
    const trecho = "responde, independentemente da existência de culpa, pela reparação dos danos";
    const l = [listado(RESPONDE, CDC.chave, trecho)];
    const pares = aSustentar({ texto: TEXTO, fontes, listados: l, ehLiteral: literal });
    expect(pares).toEqual([{ id: expect.any(String), chave: CDC.chave, rotulo: "art. 14 do CDC", trecho, afirmacao: RESPONDE }]);
    const com = (veredito: "sim" | "parcial" | "nao" | null) => conferirFundamentos({ texto: TEXTO, fontes, listados: l, ehLiteral: literal, vereditos: new Map([[pares[0]!.id, veredito && { veredito, justificativa: "Porque sim." }]]) });
    expect(com("sim")).toMatchObject({ texto: TEXTO, fundamentos: [{ situacao: "fundamentado", rotulo: "art. 14 do CDC", trecho }] });
    expect(com("parcial")).toMatchObject({ texto: TEXTO, fundamentos: [{ situacao: "com_ressalva", motivo: "O trecho de art. 14 do CDC sustenta a afirmação só em parte: porque sim." }] });
    expect(com("nao").texto).toContain("defeito do serviço. [CONFERIR O FUNDAMENTO: resumo da tese]");
    expect(com("nao").fundamentos[0]).toMatchObject({ situacao: "a_conferir", motivo: "O trecho de art. 14 do CDC não sustenta a afirmação: porque sim." });
    // A IA que não respondeu não deixa a afirmação lisa: fica sem veredito, sem marca.
    expect(com(null)).toMatchObject({ texto: TEXTO, fundamentos: [{ situacao: "sem_veredito" }], resumo: { semVeredito: 1 } });
  });

  test("rodar de novo não repete a marca, e a afirmação é achada mesmo com marca no meio", () => {
    const l = [listado(PRESUMIDO, null, null)];
    const uma = conferirFundamentos({ texto: TEXTO, fontes, listados: l, ehLiteral: literal, vereditos: new Map() });
    const duas = conferirFundamentos({ texto: uma.texto, fontes, listados: l, ehLiteral: literal, vereditos: new Map() });
    expect(duas.texto).toBe(uma.texto);
    const comMarca = "O dano moral [A COMPROVAR: julgado fora do acervo] é presumido no atraso de voo.";
    const r = conferirFundamentos({ texto: comMarca, fontes, listados: [listado("O dano moral é presumido no atraso de voo.", null, null)], ehLiteral: literal, vereditos: new Map() });
    expect(r.texto).toBe(`${comMarca} [CONFERIR O FUNDAMENTO: resumo da tese]`);
  });

  test("a marca entra depois das marcas que já seguem a frase: a da conferência dos fatos continua colada a ela", () => {
    const texto = "O dano moral é presumido no atraso de voo. [A COMPROVAR: sem fonte nos autos]\n\nFim.";
    const r = conferirFundamentos({ texto, fontes, listados: [listado("O dano moral é presumido no atraso de voo.", null, null)], ehLiteral: literal, vereditos: new Map() });
    expect(r.texto).toBe("O dano moral é presumido no atraso de voo. [A COMPROVAR: sem fonte nos autos] [CONFERIR O FUNDAMENTO: resumo da tese]\n\nFim.");
  });

  test("o resumo da marca não leva citação, data, valor nem colchete", () => {
    const r = conferirFundamentos({ texto: TEXTO, fontes, listados: [listado(PRESUMIDO, null, null, "dano [moral] do art. 186 do CC, de R$ 800,00 em 10/09/2026\nsem prova")], ehLiteral: literal, vereditos: new Map() });
    const [m] = marcasDeFundamento(r.texto);
    expect(m!.resumo).toBe("dano moral do , de em sem prova");
  });

  test("a frase que a IA listou e não está na peça é ignorada", () => {
    const r = conferirFundamentos({ texto: TEXTO, fontes, listados: [listado("Uma frase que não está no texto da peça.", null, null)], ehLiteral: literal, vereditos: new Map() });
    expect(r).toMatchObject({ texto: TEXTO, fundamentos: [] });
  });
});

describe("o estado conferida", () => {
  const atual = { atual: true, semLigacao: null };
  const base = { texto: "Texto limpo.", verificacao: { atual: true, citacoes: [] }, fatos: atual, fundamentos: { ...atual, fundamentos: [] } };

  test("as três conferências atuais e nada pendente: conferida", () => {
    expect(estadoDaConferencia(base)).toEqual({ conferida: true, faltam: [] });
  });

  test("conferência velha, IA que falhou, cliente sem IA ou sustentação sem veredito: não", () => {
    expect(estadoDaConferencia({ ...base, verificacao: { atual: false, citacoes: [] } }).faltam).toEqual(["As citações não foram verificadas no texto atual."]);
    expect(estadoDaConferencia({ ...base, fatos: null }).conferida).toBe(false);
    expect(estadoDaConferencia({ ...base, fundamentos: { atual: true, semLigacao: "ia_falhou", fundamentos: [] } }).faltam).toEqual(["A auditoria assistida dos fundamentos não rodou: a IA falhou. Confira de novo."]);
    expect(estadoDaConferencia({ ...base, fatos: { atual: true, semLigacao: "cliente_sem_ia" } }).conferida).toBe(false);
    expect(estadoDaConferencia({ ...base, fundamentos: { ...atual, fundamentos: [{ situacao: "sem_veredito" }] } }).faltam).toEqual(["1 fundamento ficou sem o veredito da IA. Confira de novo."]);
  });

  test("marca de fundamento, fato a comprovar, lei sem fonte e artigo não verificado são pendência", () => {
    const texto = "A tese. [CONFERIR O FUNDAMENTO: tese] O fato. [A COMPROVAR: prova] Conforme o art. 9.999 do CPC [CONFERIR A LEI: art. 9.999 do CPC]. E o art. 14 do CDC.";
    const r = estadoDaConferencia({ ...base, texto, verificacao: { atual: true, citacoes: [{ chave: "dispositivo:CDC:art14", selo: "nao_verificada", motivo: "Fora do acervo." }] } });
    expect(r.conferida).toBe(false);
    expect(r.faltam).toEqual(["1 fundamento a conferir.", "1 fato a comprovar.", "1 lei a conferir.", "1 artigo não verificado."]);
  });
});

describe("as citações a confirmar", () => {
  const citacoes = [
    { chave: "dispositivo:CDC:art14", trecho: "art. 14 do CDC", selo: "nao_verificada" as const, motivo: "Fora do acervo." },
    { chave: "dispositivo:CDC:art14", trecho: "art. 14 do CDC", selo: "nao_verificada" as const, motivo: "Fora do acervo." },
    { chave: "dispositivo:CPC:art337", trecho: "art. 337 do CPC", selo: "verificada" as const, motivo: "" },
    { chave: "sumula:STJ:999", trecho: "Súmula 999 do STJ", selo: "nao_verificada" as const, motivo: "Fora do acervo." },
  ];

  test("só as não verificadas, uma vez cada, com a confirmação de quem confirmou", () => {
    const confirmacao = { chave: "dispositivo:CDC:art14", trecho: "art. 14 do CDC", por: "u1", em: "2026-12-06T10:00:00.000Z" };
    expect(citacoesAConfirmar(citacoes, [confirmacao])).toEqual([
      { chave: "dispositivo:CDC:art14", trecho: "art. 14 do CDC", motivo: "Fora do acervo.", confirmacao },
      { chave: "sumula:STJ:999", trecho: "Súmula 999 do STJ", motivo: "Fora do acervo.", confirmacao: null },
    ]);
  });

  test("a confirmação vale para a mesma citação, não para outra com a mesma chave", () => {
    const r = citacoesAConfirmar(citacoes, [{ chave: "dispositivo:CDC:art14", trecho: "art. 14, do CDC", por: "u1", em: "x" }]);
    expect(r[0]!.confirmacao).toBeNull();
  });
});
