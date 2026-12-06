/**
 * As leis no acervo, dispositivo por dispositivo: a carga (CF, CPC e CC com as
 * versões datadas; as demais pelo texto compilado, só com a redação atual), a
 * busca por texto e o dispositivo em vigor numa data. Tudo com o normas.leg.br
 * de mentira, servindo as fixtures guardadas em packages/tribunais/test/fixtures.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { extrairCitacoes, hojeEm, somarDias } from "@decreta/core";
import { createTestDatabase, hasTestDatabase, type TestDatabase } from "@decreta/db/testing";
import { SLUG_DA_DEMONSTRACAO } from "../src/demonstracao/slug.ts";
import { createAuth } from "../src/auth.ts";
import { readEnv } from "../src/env.ts";
import { criarEscritorio } from "../src/escritorio-novo.ts";
import { guardarLeiDaTabela, guardarLeisDaTabela, redacaoDiferenteNaData, verificarCitacoes } from "../src/servicos/acervo.ts";
import { buscarNasLeis, dispositivoPelaChave, rotuloDoDispositivo } from "../src/servicos/leis.ts";
import { pedidoDeCitacao } from "@decreta/ia";

const fixture = (nome: string) => Bun.file(new URL(`../../../packages/tribunais/test/fixtures/${nome}`, import.meta.url));

const URN_CPC = "urn:lex:br:federal:lei:2015-03-16;13105";
const URL_CDC = "https://normas.leg.br/?urn=urn:lex:br:federal:lei:1990-09-11;8078";
const TEXTO_COMPILADO_CDC = "https://normas.leg.br/api/public/binario/1cc33b77-e5a0-4723-b7fa-ec501fd65c46/texto";
const TEXTO_COMPILADO_CLT = "https://normas.leg.br/api/public/binario/clt/texto";
const ART14_CDC =
  "O fornecedor de serviços responde, independentemente da existência de culpa, pela reparação dos danos causados aos consumidores por defeitos relativos à prestação dos serviços, bem como por informações insuficientes ou inadequadas sobre sua fruição e riscos.";

/** A CLT com o texto compilado cortado: a contagem de artigos não fecha, e ela fica fora da tabela. */
const CLT = {
  legislationIdentifier: "urn:lex:br:federal:decreto.lei:1943-05-01;5452",
  name: "Decreto-Lei nº 5.452 de 01/05/1943",
  alternateName: ["DEL-5452-1943-05-01", "Consolidação das Leis do Trabalho"],
  encoding: [{ version: "Current", additionalType: "CompilacaoMonoVigenteNaCD", contentUrl: "https://normas.leg.br/api/binario/clt/texto" }],
};
/** O dia fixo das verificações: o selo não depende do relógio de quem roda o teste. */
const HOJE = "2026-12-06";
const NOME_CPC = "Código de Processo Civil (2015) (CPC)";
const NOME_CDC = "Código de Proteção e Defesa do Consumidor (CPDC)";
const SO_A_ATUAL = "A fonte só traz a redação atual, sem as versões anteriores: se o fato for antigo, confira a redação que valia na época.";
const DUAS_REDACOES = "A redação atual vale desde 30/07/2024; a anterior valeu de 16/03/2015 a 29/07/2024.";

const CLT_CORTADA = "<html><body><p>Art. 1º Esta Consolidação estatui as normas.</p><p>Art. 3º Considera-se empregado toda pessoa física.</p></body></html>";

describe.skipIf(!hasTestDatabase)("as leis no acervo, dispositivo por dispositivo", () => {
  let t: TestDatabase;
  let cpc: any;
  let cdc: unknown;
  let cdcCompilado = "";
  /** O escritório de demonstração: confere só no acervo, sem ir à fonte. */
  let demo = "";
  const pedidos: string[] = [];
  const avisos: { msg: string; extra?: Record<string, unknown> }[] = [];
  const log = (msg: string, extra?: Record<string, unknown>) => void avisos.push({ msg, extra });
  const fetch = (async (url: string) => {
    const u = decodeURIComponent(String(url));
    pedidos.push(u);
    if (u === TEXTO_COMPILADO_CDC) return new Response(cdcCompilado);
    if (u === TEXTO_COMPILADO_CLT) return new Response(CLT_CORTADA);
    if (u.includes("13105")) return Response.json(cpc);
    if (u.includes("8078")) return Response.json(cdc);
    if (u.includes("5452")) return Response.json(CLT);
    return Response.json({ urn: "?" });
  }) as unknown as typeof globalThis.fetch;
  const linhas = async (chave: string): Promise<Record<string, unknown>[]> => [...(await t.owner`select texto, vigente_desde::text as desde, vigente_ate::text as ate, revogado, so_redacao_atual from acervo_dispositivos where chave = ${chave} order by vigente_desde nulls first, vigente_ate nulls last`)];
  const total = async () => Number((await t.owner`select count(*) from acervo_dispositivos`)[0]!.count);

  beforeAll(async () => {
    t = await createTestDatabase();
    cpc = await fixture("normas-cpc.json").json();
    cdc = await fixture("normas-cdc.json").json();
    cdcCompilado = await fixture("normas-cdc-compilado.html").text();
  }, 60_000);

  afterAll(async () => {
    await t?.drop();
  });

  test("a carga guarda cada versão: as datadas do CPC e a redação atual do CDC; a CLT que não fecha a contagem fica de fora", async () => {
    // CPC, CDC e CLT existem na fonte; as outras leis da lista, não (o normas de mentira não conhece).
    expect(await guardarLeisDaTabela({ db: t.db, fetch, log })).toEqual({ leis: 3 });
    expect(await linhas("dispositivo:CPC:art1003_par6")).toEqual([
      { texto: "O recorrente comprovará a ocorrência de feriado local no ato de interposição do recurso.", desde: "2015-03-16", ate: "2024-07-29", revogado: false, so_redacao_atual: false },
      { texto: expect.stringContaining("O recorrente comprovará a ocorrência de feriado local no ato de interposição do recurso, e, se não o fizer"), desde: "2024-07-30", ate: null, revogado: false, so_redacao_atual: false },
    ]);
    expect(await linhas("dispositivo:CPC:art246_inc1")).toMatchObject([{ texto: "pelo correio;" }, { texto: "(Revogado)", desde: "2021-08-26", revogado: true }]);
    expect(await linhas("dispositivo:CDC:art14")).toEqual([{ texto: ART14_CDC, desde: null, ate: null, revogado: false, so_redacao_atual: true }]);
    expect(await linhas("dispositivo:CDC:art6_inc8")).toHaveLength(1);
    // A CLT: a norma está no acervo, mas nenhum dispositivo dela, e o motivo fica no log.
    expect(Number((await t.owner`select count(*) from acervo_dispositivos where sigla = 'CLT'`)[0]!.count)).toBe(0);
    expect(avisos.find((a) => a.extra?.sigla === "CLT")?.extra?.erro).toContain("Separação dos artigos incoerente");
  });

  test("rodar de novo não duplica nada", async () => {
    const antes = await total();
    expect(antes).toBeGreaterThan(200);
    await guardarLeisDaTabela({ db: t.db, fetch, log });
    expect(await total()).toBe(antes);
  });

  test("a busca acha pelo texto, só a versão em vigor, com o rótulo montado pelo servidor", async () => {
    const achados = await buscarNasLeis(t.db, { termos: "feriado local na interposição do recurso" });
    expect(achados[0]).toEqual({
      chave: "dispositivo:CPC:art1003_par6",
      rotulo: "art. 1.003, § 6º, do CPC",
      texto: expect.stringContaining("o tribunal determinará a correção do vício formal"),
      revogado: false,
      vigencia: { desde: "2024-07-30", ate: null, soRedacaoAtual: false },
      fonte: { nome: "normas.leg.br (Congresso Nacional)", url: `https://normas.leg.br/?urn=${URN_CPC}!art1003_par6`, capturadoEm: expect.any(String) },
    });
    expect(achados.filter((a) => a.chave === "dispositivo:CPC:art1003_par6")).toHaveLength(1);

    const doCdc = await buscarNasLeis(t.db, { termos: "fornecedor de serviços responde pela reparação dos danos", sigla: "CDC", limite: 3 });
    expect(doCdc.length).toBeLessThanOrEqual(3);
    expect(doCdc.every((a) => a.chave.startsWith("dispositivo:CDC:"))).toBe(true);
    expect(doCdc[0]).toMatchObject({ chave: "dispositivo:CDC:art14", rotulo: "art. 14 do CDC", vigencia: { desde: null, ate: null, soRedacaoAtual: true }, fonte: { url: URL_CDC } });
    expect(await buscarNasLeis(t.db, { termos: "de a o" })).toEqual([]);
  });

  test("o rótulo volta para a mesma chave pelo extrator de citações", () => {
    for (const chave of ["dispositivo:CPC:art1003_par6", "dispositivo:CDC:art6_inc8", "dispositivo:CDC:art2_par1u", "dispositivo:CC:art48-A", "dispositivo:CF:art5_inc35", "dispositivo:LEI-9099-1995:art3_par1_inc2"]) {
      expect(extrairCitacoes(rotuloDoDispositivo(chave))[0]?.chave).toBe(chave);
    }
    expect(rotuloDoDispositivo("dispositivo:CDC:art4_inc2_ali1")).toBe("art. 4º, II, a, do CDC");
    expect(rotuloDoDispositivo("dispositivo:LEI-9099-1995:art3")).toBe("art. 3º da Lei nº 9.099/1995");
  });

  // O extrator não lê alínea nem parágrafo com letra ("§ 6º-A"): a citação desses sai como não verificada, nunca com o selo de outro dispositivo.
  test("toda chave guardada pela carga é aceita por citar, e só a alínea e o parágrafo com letra não voltam pelo extrator", async () => {
    const chaves = [...new Set((await t.owner<{ chave: string }[]>`select chave from acervo_dispositivos`).map((d) => d.chave))];
    expect(chaves.length).toBeGreaterThan(100);
    const recusadas = chaves.filter((chave) => !pedidoDeCitacao.safeParse({ chave, trecho: "um trecho qualquer com mais de vinte letras", afirmacao: "Uma afirmação qualquer." }).success);
    expect(recusadas).toEqual([]);
    const semVolta = chaves.filter((chave) => extrairCitacoes(rotuloDoDispositivo(chave))[0]?.chave !== chave);
    expect(semVolta.filter((chave) => !/_ali\d|_par\d+-[A-Z]/.test(chave))).toEqual([]);
    expect(semVolta).toContain("dispositivo:CPC:art85_par6-A");
  });

  test("o dispositivo pela chave, na versão em vigor na data (hoje, se não disser)", async () => {
    expect((await dispositivoPelaChave(t.db, "dispositivo:CPC:art1003_par6", "2020-01-10"))?.texto).toBe("O recorrente comprovará a ocorrência de feriado local no ato de interposição do recurso.");
    expect(await dispositivoPelaChave(t.db, "dispositivo:CPC:art1003_par6", "2024-07-29")).toMatchObject({ vigencia: { desde: "2015-03-16", ate: "2024-07-29" } });
    expect(await dispositivoPelaChave(t.db, "dispositivo:CPC:art1003_par6")).toMatchObject({ vigencia: { desde: "2024-07-30", ate: null } });
    // Antes de a lei existir, não há versão.
    expect(await dispositivoPelaChave(t.db, "dispositivo:CPC:art1003_par6", "2010-01-01")).toBeNull();
    // Só a redação atual: serve para qualquer data, e diz que é só a atual.
    expect(await dispositivoPelaChave(t.db, "dispositivo:CDC:art14", "1995-01-01")).toMatchObject({ texto: ART14_CDC, vigencia: { soRedacaoAtual: true } });
    expect(await dispositivoPelaChave(t.db, "dispositivo:CDC:art999")).toBeNull();
  });

  test("a verificação lê da tabela: o CDC sai verificado na demonstração, sem ir à fonte", async () => {
    const env = readEnv({ DATABASE_URL: "postgres://unused@localhost/unused", BETTER_AUTH_SECRET: "x".repeat(64), BETTER_AUTH_URL: "http://localhost:8787" });
    const { organizationId } = await criarEscritorio(t.db, createAuth(t.db, env), {
      nome: "Escritório de demonstração",
      slug: SLUG_DA_DEMONSTRACAO,
      dono: { email: "demo@decreta.local", nome: "Sócia da Demonstração", senha: "senha-bem-longa-123", cargo: "Advogada", oabNumero: "1.234", oabUf: "SC" },
    });
    demo = organizationId;
    const antes = pedidos.length;
    const citacoes = await verificarCitacoes({ db: t.db, fetch }, organizationId, "O art. 14 do CDC, o art. 6º, VIII, do CDC, o art. 1.003, § 6º, do CPC e o art. 246, I, do CPC.", { hoje: HOJE });
    expect(pedidos.length).toBe(antes);
    expect(citacoes.map((c) => [c.trecho, c.selo, c.motivo])).toEqual([
      // Só a redação atual: o motivo diz que as antigas não estão na fonte, sem rebaixar o selo.
      ["art. 14 do CDC", "verificada", `Em vigor no texto compilado do ${NOME_CDC}. ${SO_A_ATUAL}`],
      ["art. 6º, VIII, do CDC", "verificada", `Em vigor no texto compilado do ${NOME_CDC}. ${SO_A_ATUAL}`],
      // Duas versões datadas: desde quando vale a atual e até quando valeu a anterior; o selo continua verificado.
      ["art. 1.003, § 6º, do CPC", "verificada", `Em vigor no texto compilado do ${NOME_CPC}. ${DUAS_REDACOES}`],
      ["art. 246, I, do CPC", "com_ressalva", "Revogado em 26/08/2021."],
    ]);
    expect(citacoes[0]).toMatchObject({ texto: ART14_CDC, fonte: { nome: "normas.leg.br (Congresso Nacional)", url: URL_CDC } });
    expect(citacoes[2]!.texto).toContain("o tribunal determinará a correção do vício formal");
  });

  test("redação mudada há menos de 12 meses: o selo vira com ressalva; no dia em que faz 12 meses, volta a verificado", async () => {
    const citar = async (texto: string, hoje: string) => (await verificarCitacoes({ db: t.db, fetch }, demo, texto, { hoje }))[0];
    expect(await citar("o art. 1.003, § 6º, do CPC", "2025-07-29")).toMatchObject({
      selo: "com_ressalva",
      motivo: `Em vigor no texto compilado do ${NOME_CPC}. ${DUAS_REDACOES} A mudança tem menos de 12 meses: confira qual redação se aplica à data do fato.`,
    });
    expect(await citar("o art. 1.003, § 6º, do CPC", "2025-07-30")).toMatchObject({ selo: "verificada", motivo: `Em vigor no texto compilado do ${NOME_CPC}. ${DUAS_REDACOES}` });
    // Num dia em que a original ainda valia, não há redação anterior a avisar.
    expect(await citar("o art. 1.003, § 6º, do CPC", "2020-01-10")).toMatchObject({ selo: "verificada", motivo: `Em vigor no texto compilado do ${NOME_CPC}.` });
    // Revogado continua como antes, mesmo com versão anterior guardada e revogação recente.
    expect(await citar("o art. 246, I, do CPC", "2021-09-01")).toMatchObject({ selo: "com_ressalva", motivo: "Revogado em 26/08/2021." });
  });

  test("a redação em vigor numa data é diferente da atual? Só responde quando a fonte tem as versões datadas", async () => {
    const par6 = "dispositivo:CPC:art1003_par6";
    expect(await redacaoDiferenteNaData(t.db, par6, "2020-01-10", HOJE)).toBe(true);
    expect(await redacaoDiferenteNaData(t.db, par6, "2024-07-29", HOJE)).toBe(true);
    expect(await redacaoDiferenteNaData(t.db, par6, "2024-07-30", HOJE)).toBe(false);
    expect(await redacaoDiferenteNaData(t.db, par6, "2025-03-01", HOJE)).toBe(false);
    // Com outro "hoje", a atual é outra: em 10/01/2020 valia a original.
    expect(await redacaoDiferenteNaData(t.db, par6, "2016-05-01", "2020-01-10")).toBe(false);
    // Não dá para saber: antes de a lei existir, lei só com a redação atual, chave fora da tabela.
    expect(await redacaoDiferenteNaData(t.db, par6, "2010-01-01", HOJE)).toBeNull();
    expect(await redacaoDiferenteNaData(t.db, "dispositivo:CDC:art14", "1995-01-01", HOJE)).toBeNull();
    expect(await redacaoDiferenteNaData(t.db, "dispositivo:CDC:art999", "2020-01-01", HOJE)).toBeNull();
  });

  test("artigo alterado vira versão nova: com a data no CPC; no CDC, a anterior se encerra na véspera da cópia", async () => {
    // O normas.leg.br passa a trazer uma terceira redação do art. 1.003, § 6º, do CPC.
    const par6 = [cpc.hasPart].flat().flatMap(function achar(no: any): any[] {
      return String(no.legislationIdentifier).endsWith("!art1003_par6") ? [no] : [no.hasPart ?? []].flat().flatMap(achar);
    })[0];
    par6.workExample[1].temporalCoverage = "2024-07-30/2026-11-30";
    par6.workExample.push({ legislationType: "Text_Change_Version", legislationDate: "2026-12-01", text: "O recorrente comprovará o feriado local por qualquer meio idôneo." });
    // E o texto compilado do CDC traz o art. 14 com outra redação.
    cdcCompilado = cdcCompilado.replace(ART14_CDC, "O fornecedor de serviços responde pelos danos, com nova redação.");
    const antes = await total();
    await guardarLeisDaTabela({ db: t.db, fetch, log });
    expect(await total()).toBe(antes + 2);
    expect((await linhas("dispositivo:CPC:art1003_par6")).map((l: any) => [l.desde, l.ate])).toEqual([
      ["2015-03-16", "2024-07-29"],
      ["2024-07-30", "2026-11-30"],
      ["2026-12-01", null],
    ]);
    expect(await linhas("dispositivo:CDC:art14")).toEqual([
      { texto: ART14_CDC, desde: null, ate: somarDias(hojeEm(), -1), revogado: false, so_redacao_atual: true },
      { texto: "O fornecedor de serviços responde pelos danos, com nova redação.", desde: null, ate: null, revogado: false, so_redacao_atual: true },
    ]);
    // Rodar de novo, de novo não duplica; a busca e a verificação passam à redação nova.
    await guardarLeisDaTabela({ db: t.db, fetch, log });
    expect(await total()).toBe(antes + 2);
    expect((await dispositivoPelaChave(t.db, "dispositivo:CDC:art14"))?.texto).toBe("O fornecedor de serviços responde pelos danos, com nova redação.");
    expect((await buscarNasLeis(t.db, { termos: "fornecedor serviços responde danos", sigla: "CDC" })).filter((a) => a.chave === "dispositivo:CDC:art14")).toHaveLength(1);
  });

  test("a Lei 8.213 entra sem remissões puras; outra repetição deixa a lei inteira fora", async () => {
    const sigla = "LEI-8213-1991";
    const urn = "urn:lex:br:federal:lei:1991-07-24;8213";
    const compilado = "https://normas.leg.br/api/public/binario/136c5dc1-cc37-449e-ad41-3ba4b3675031/texto";
    const trecho = await fixture("normas-lei-8213-remissoes.html").text();
    // Só o trecho relevante é real; os demais artigos completam a sequência exigida pela carga.
    const artigos = (inicio: number, quantidade: number) => Array.from({ length: quantidade }, (_, i) => `<p>Art. ${inicio + i}. Texto do artigo.</p>`).join("");
    let html = artigos(1, 73) + trecho + "<p>Art. 73-A. Outro texto normativo.</p>" + artigos(74, 83);
    const falhas: Record<string, unknown>[] = [];
    const fetchLei = (async (url: string) => {
      if (String(url) === compilado) return new Response(html);
      return Response.json({
        legislationIdentifier: urn,
        name: "Lei nº 8.213 de 24/07/1991",
        encoding: [{ version: "Current", contentUrl: compilado }],
      });
    }) as unknown as typeof globalThis.fetch;
    const deps = { db: t.db, fetch: fetchLei, log: (_msg: string, extra?: Record<string, unknown>) => { if (extra) falhas.push(extra); } };
    const antes = await total();
    await guardarLeiDaTabela(deps, sigla);
    expect(falhas).toEqual([expect.objectContaining({ sigla, erro: expect.stringContaining("o dispositivo art73-A aparece duas vezes") })]);
    expect(await total()).toBe(antes);
    expect(await dispositivoPelaChave(t.db, `dispositivo:${sigla}:art1`)).toBeNull();

    html = artigos(1, 73) + trecho + artigos(74, 83);
    falhas.length = 0;
    await guardarLeiDaTabela(deps, sigla);
    expect(falhas).toEqual([]);
    expect(await linhas(`dispositivo:${sigla}:art73-A`)).toEqual([
      { texto: "No caso de salário-maternidade pago diretamente pela Previdência Social, o benefício será concedido no prazo de até 30 (trinta) dias, a contar do requerimento administrativo.", desde: null, ate: null, revogado: false, so_redacao_atual: true },
    ]);
    expect((await dispositivoPelaChave(t.db, `dispositivo:${sigla}:art73-A_par3`))?.texto).toContain("Lei nº 15.415, de 25/5/2026");
    expect(await dispositivoPelaChave(t.db, `dispositivo:${sigla}:art156`)).not.toBeNull();
    for (const letra of "BCDEFGH") expect(await linhas(`dispositivo:${sigla}:art73-${letra}`)).toEqual([]);
    expect(await total()).toBe(antes + 162);
    await guardarLeiDaTabela(deps, sigla);
    expect(await total()).toBe(antes + 162);

    const citacoes = await verificarCitacoes(deps, demo, [..."ABCDEFGH"].map((letra) => `o art. 73-${letra} da Lei nº 8.213/1991`).join("; "), { hoje: HOJE });
    expect(citacoes).toHaveLength(8);
    expect(citacoes[0]).toMatchObject({ chave: `dispositivo:${sigla}:art73-A`, selo: "verificada", texto: expect.stringContaining("salário-maternidade") });
    for (const citacao of citacoes.slice(1)) expect(citacao).toMatchObject({
      selo: "com_ressalva",
      motivo: "A lei existe, mas a fonte não traz o texto de cada artigo. Confira o artigo no Diário Oficial.",
      texto: null,
    });
  });
});
