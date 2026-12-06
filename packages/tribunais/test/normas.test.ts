import { describe, expect, test } from "bun:test";
import { acharDispositivo, baixarNorma, baixarTextoCompilado, ErroNormas, lerNorma, separarArtigos, textoCompilado, urnDaNorma, versoesDaNorma } from "../src/index.ts";

const URN_CPC = "urn:lex:br:federal:lei:2015-03-16;13105";
const no = (sufixo: string, extra: Record<string, unknown> = {}) => ({ "@type": "Legislation", legislationIdentifier: `${URN_CPC}!${sufixo}`, "@id": `https://normas.leg.br/?urn=${URN_CPC}!${sufixo}`, ...extra });
const versao = (tipo: string, data: string, text: string) => ({ "@type": "Legislation", legislationType: tipo, legislationDate: data, text });

/** Como o normas.leg.br responde (JSON-LD, encurtado do CPC real). */
const CPC = {
  "@type": "Legislation",
  legislationIdentifier: URN_CPC,
  name: "Lei nº 13.105 de 16/03/2015",
  alternateName: ["LEI-13105-2015-03-16", "Código de Processo Civil (2015) (CPC)"],
  dateModified: "2025-03-13",
  hasPart: [
    no("art12", {
      hasPart: [
        no("art12_cpt", {
          workExample: [
            versao("Original_Version", "2015-03-16", "Os juízes e os tribunais deverão obedecer à ordem cronológica de conclusão."),
            versao("Text_Change_Version", "2016-02-04", "Os juízes e os tribunais atenderão, preferencialmente, à ordem cronológica de conclusão."),
          ],
        }),
      ],
    }),
    no("art246", { hasPart: [no("art246_cpt_inc1", { workExample: [versao("Original_Version", "2015-03-16", "pelo correio;"), versao("Repeal_Version", "2021-08-26", "(Revogado)")] })] }),
    no("art53_cpt_inc1_ali4,lei-13894-2019-10-29", {
      workExample: versao("Insertion_Version", "2019-10-29", 'de domicílio da vítima de violência doméstica, nos termos da <span xmlns="http://www.lexml.gov.br/1.0">Lei nº 11.340</span>;'),
    }),
    no("art927_par5", { workExample: versao("Original_Version", "2015-03-16", "Os tribunais darão publicidade a seus precedentes.") }),
  ],
};

/** A CLT, o CDC e outras vêm só com os dados da norma, sem o texto por dispositivo. */
const CDC = { "@type": "Legislation", legislationIdentifier: "urn:lex:br:federal:lei:1990-09-11;8078", name: "Lei nº 8.078 de 11/09/1990", alternateName: ["LEI-8078-1990-09-11", "Código de Defesa do Consumidor"] };

describe("legislação pelo normas.leg.br", () => {
  test("o identificador da norma pela sigla da citação; lei sem a data completa também serve", () => {
    expect(urnDaNorma("CPC")).toBe(URN_CPC);
    expect(urnDaNorma("CF")).toBe("urn:lex:br:federal:constituicao:1988-10-05;1988");
    expect(urnDaNorma("LEI-12527-2011")).toBe("urn:lex:br:federal:lei:2011;12527");
    expect(urnDaNorma("XYZ")).toBeNull();
  });

  test("cada dispositivo com o texto em vigor, revogado marcado e o que foi incluído por lei posterior", () => {
    const cpc = lerNorma(CPC)!;
    expect([cpc.nome, cpc.apelido, cpc.atualizadoEm, cpc.porDispositivo]).toEqual(["Lei nº 13.105 de 16/03/2015", "Código de Processo Civil (2015) (CPC)", "2025-03-13", true]);
    expect(acharDispositivo(cpc, "art12")).toEqual({
      id: "art12_cpt",
      texto: "Os juízes e os tribunais atenderão, preferencialmente, à ordem cronológica de conclusão.",
      revogado: false,
      desde: "2016-02-04",
      url: `https://normas.leg.br/?urn=${URN_CPC}!art12_cpt`,
    });
    // Inciso do caput: a citação escreve "art. 246, I", o normas.leg.br, "art246_cpt_inc1".
    expect(acharDispositivo(cpc, "art246_inc1")).toMatchObject({ texto: "(Revogado)", revogado: true, desde: "2021-08-26" });
    expect(acharDispositivo(cpc, "art53_inc1_ali4")).toMatchObject({ texto: "de domicílio da vítima de violência doméstica, nos termos da Lei nº 11.340;" });
    expect(acharDispositivo(cpc, "art927_par5")?.texto).toBe("Os tribunais darão publicidade a seus precedentes.");
    expect(acharDispositivo(cpc, "art927_par9")).toBeNull();
  });

  test("norma sem o texto por dispositivo: existe, mas não dá para conferir o artigo", () => {
    const cdc = lerNorma(CDC)!;
    expect([cdc.apelido, cdc.porDispositivo]).toEqual(["Código de Defesa do Consumidor", false]);
    expect(acharDispositivo(cdc, "art14")).toBeNull();
  });

  test("baixa pela URN; norma que não existe volta só com a URN e vira null", async () => {
    const pedidos: string[] = [];
    const fetchFalso = (async (url: string) => {
      pedidos.push(String(url));
      return Response.json(String(url).includes("13105") ? CPC : { urn: "urn:lex:br:federal:lei:2011;99999" });
    }) as unknown as typeof fetch;
    expect((await baixarNorma(URN_CPC, { fetch: fetchFalso }))?.nome).toBe("Lei nº 13.105 de 16/03/2015");
    expect(await baixarNorma("urn:lex:br:federal:lei:2011;99999", { fetch: fetchFalso })).toBeNull();
    expect(pedidos[0]).toBe(`https://normas.leg.br/api/public/normas?urn=${encodeURIComponent(URN_CPC)}&tipo_documento=maior-detalhe`);
  });

  test("fonte fora do ar: erro", async () => {
    await expect(baixarNorma(URN_CPC, { fetch: (async () => new Response("", { status: 502 })) as unknown as typeof fetch })).rejects.toBeInstanceOf(ErroNormas);
  });
});

/**
 * Fixtures do normas.leg.br (CC BY 4.0), baixadas em 06/12/2026 e cortadas:
 * - normas-cpc.json: o JSON do CPC com só seis artigos (12, 53, 85, 246, 1.003 e 1.060), parte deles pela metade;
 * - normas-cdc.json: o JSON do CDC sem o `mentions` e o `@reverse` (a norma vem sem texto por dispositivo);
 * - normas-cdc-compilado.html: o texto compilado do CDC sem imagens nem estilos, inteiro até o art. 14,
 *   do art. 15 ao 109 só o caput, e do art. 110 ao fim inteiro (com os trechos citados de outra lei).
 */
const fixture = (nome: string) => Bun.file(new URL(`./fixtures/${nome}`, import.meta.url));

describe("as versões datadas de cada dispositivo (CF, CPC e CC)", () => {
  test("cada versão com o texto e a vigência, pela chave da citação", async () => {
    const versoes = versoesDaNorma(await fixture("normas-cpc.json").json());
    const artigos = new Set(versoes.map((v) => v.dispositivo.split("_")[0]));
    expect([...artigos].sort()).toEqual(["art1003", "art1060", "art12", "art246", "art53", "art85"]);
    expect(versoes.filter((v) => v.dispositivo === "art1003_par6")).toEqual([
      {
        dispositivo: "art1003_par6",
        texto: "O recorrente comprovará a ocorrência de feriado local no ato de interposição do recurso.",
        revogado: false,
        desde: "2015-03-16",
        ate: "2024-07-29",
        url: `https://normas.leg.br/?urn=${URN_CPC}!art1003_par6`,
      },
      {
        dispositivo: "art1003_par6",
        texto:
          "O recorrente comprovará a ocorrência de feriado local no ato de interposição do recurso, e, se não o fizer, o tribunal determinará a correção do vício formal, ou poderá desconsiderá-lo caso a informação já conste do processo eletrônico.",
        revogado: false,
        desde: "2024-07-30",
        ate: null,
        url: `https://normas.leg.br/?urn=${URN_CPC}!art1003_par6`,
      },
    ]);
  });

  test("caput sem o '_cpt', revogação com a data, letra do artigo como a citação escreve e nada do texto de outra lei", async () => {
    const versoes = versoesDaNorma(await fixture("normas-cpc.json").json());
    const de = (id: string) => versoes.filter((v) => v.dispositivo === id);
    expect(de("art12").map((v) => [v.desde, v.ate])).toEqual([
      ["2015-03-16", "2016-02-03"],
      ["2016-02-04", null],
    ]);
    expect(de("art246_inc1").at(-1)).toMatchObject({ texto: "(Revogado)", revogado: true, desde: "2021-08-26", ate: null });
    expect(de("art53_inc1_ali4")[0]!.texto).toStartWith("de domicílio da vítima de violência doméstica e familiar");
    expect(de("art85_par6-A")[0]).toMatchObject({ desde: "2022-06-02", ate: null });
    expect(de("art1060")[0]!.texto).not.toContain("<");
    // O art. 1.060 altera outra lei: o texto dela, citado dentro do artigo, não é dispositivo do CPC.
    expect(versoes.some((v) => /_(alt|omi)\d/.test(v.dispositivo))).toBe(false);
    expect(versoes.every((v) => /^art\d/.test(v.dispositivo))).toBe(true);
  });

  test("o mesmo dispositivo em dois nós (medida provisória e depois lei) vira uma lista só, sem duas versões na mesma data", () => {
    const urn = "urn:lex:br:federal:lei:2002-01-10;10406";
    const no = (sufixo: string, workExample: unknown[]) => ({ legislationIdentifier: `${urn}!${sufixo}`, "@id": `https://normas.leg.br/?urn=${urn}!art50_par1`, workExample });
    const versoes = versoesDaNorma({
      legislationIdentifier: urn,
      name: "Lei nº 10.406 de 10/01/2002",
      hasPart: [
        no("art50_par1,mpv-881-2019-04-30", [
          { legislationType: "Insertion_Version", legislationDate: "2019-04-30", temporalCoverage: "2019-04-30/2019-09-19", text: "Texto da medida provisória." },
          { legislationType: "Suppression_Version", legislationDate: "2019-09-20", text: "(Suprimido)" },
        ]),
        no("art50_par1,lei-13874-2019-09-20", [{ legislationType: "Insertion_Version", legislationDate: "2019-09-20", text: "Texto da lei." }]),
      ],
    });
    expect(versoes.map((v) => [v.dispositivo, v.desde, v.ate, v.texto])).toEqual([
      ["art50_par1", "2019-04-30", "2019-09-19", "Texto da medida provisória."],
      ["art50_par1", "2019-09-20", null, "Texto da lei."],
    ]);
  });

  test("revogado é só o que o leitor de hoje chama de revogado: suspensão de aplicação não é revogação", () => {
    const urn = "urn:lex:br:federal:lei:2015-03-16;13105";
    const versoes = versoesDaNorma({
      legislationIdentifier: urn,
      name: "Lei nº 13.105 de 16/03/2015",
      hasPart: [
        // O CPC, art. 611: o texto continua, com a aplicação suspensa por um tempo.
        { legislationIdentifier: `${urn}!art611_cpt`, workExample: [{ legislationType: "Applicability_Suppression_Version", legislationDate: "2020-06-10", text: "O processo de inventário e de partilha deve ser instaurado dentro de 2 (dois) meses." }] },
        { legislationIdentifier: `${urn}!art246_cpt_inc1`, workExample: [{ legislationType: "Repeal_Version", legislationDate: "2021-08-26", text: "(Revogado)" }] },
      ],
    });
    expect(versoes.map((v) => [v.dispositivo, v.revogado])).toEqual([
      ["art611", false],
      ["art246_inc1", true],
    ]);
  });
});

describe("o texto compilado (CDC, CLT, CP, CPP, CTN, LINDB, Lei 9.099/1995 e Lei 8.213/1991)", () => {
  const URL_CDC = "https://normas.leg.br/?urn=urn:lex:br:federal:lei:1990-09-11;8078";

  test("o endereço do texto compilado em vigor, pelo caminho público do portal", async () => {
    expect(textoCompilado(await fixture("normas-cdc.json").json())).toBe("https://normas.leg.br/api/public/binario/1cc33b77-e5a0-4723-b7fa-ec501fd65c46/texto");
    // A LINDB e a Lei 9.099 vêm sem o tipo; a CF traz também as traduções.
    const encoding = [
      { version: "Original", contentUrl: "https://normas.leg.br/api/binario/a/texto" },
      { version: "Current", additionalType: "CompilacaoMonoVigenteTraduzida", contentUrl: "https://normas.leg.br/api/binario/b/texto" },
      { version: "Current", contentUrl: "https://normas.leg.br/api/binario/c/texto" },
    ];
    expect(textoCompilado({ encoding })).toBe("https://normas.leg.br/api/public/binario/c/texto");
    expect(textoCompilado({ encoding: encoding.slice(0, 2) })).toBeNull();
  });

  test("os artigos do CDC, cada dispositivo pela chave da citação, só com a redação atual", async () => {
    const { artigos, dispositivos } = separarArtigos(await fixture("normas-cdc-compilado.html").text(), { url: URL_CDC, minimoDeArtigos: 119 });
    expect(artigos).toBe(119);
    const texto = (id: string) => dispositivos.find((d) => d.dispositivo === id)?.texto;
    expect(texto("art2")).toBe("Consumidor é toda pessoa física ou jurídica que adquire ou utiliza produto ou serviço como destinatário final.");
    expect(texto("art2_par1u")).toBe("Equipara-se a consumidor a coletividade de pessoas, ainda que indetermináveis, que haja intervindo nas relações de consumo.");
    expect(texto("art3_par1")).toBe("Produto é qualquer bem, móvel ou imóvel, material ou imaterial.");
    expect(texto("art4_inc2_ali1")).toBe("por iniciativa direta;");
    expect(texto("art6_inc8")).toBe(
      "a facilitação da defesa de seus direitos, inclusive com a inversão do ônus da prova, a seu favor, no processo civil, quando, a critério do juiz, for verossímil a alegação ou quando for ele hipossuficiente, segundo as regras ordinárias de experiências;",
    );
    // Seguido de título de capítulo: o título não gruda no texto.
    expect(texto("art7_par1u")).toBe("Tendo mais de um autor a ofensa, todos responderão solidariamente pela reparação dos danos previstos nas normas de consumo.");
    expect(texto("art11-A")).toBe("(VETADO na Lei nº 13.425, de 30/3/2017)");
    expect(texto("art54-G")).toStartWith("Sem prejuízo do disposto no art. 39 deste Código");
    // O último artigo, antes do local, da data e das assinaturas.
    expect(texto("art119")).toBe("Revogam-se as disposições em contrário.");
    // O art. 114 cita o art. 15 de outra lei: a citação fica no texto dele, não vira o art. 15 do CDC.
    expect(texto("art114")).toContain('"Art. 15. Decorridos sessenta dias');
    expect(texto("art15")).toBe("(VETADO).");
    expect(dispositivos.every((d) => d.desde === null && d.ate === null && d.url === URL_CDC)).toBe(true);
    expect(new Set(dispositivos.map((d) => d.dispositivo)).size).toBe(dispositivos.length);
  });

  const html = (...paragrafos: string[]) => `<html><body>${paragrafos.map((p) => `<p>${p}</p>`).join("")}</body></html>`;

  test("a Lei 8.213 mantém o art. 73-A com texto e ignora o repetido e os arts. 73-B a 73-H só com remissão", async () => {
    // Recorte literal do compilado: do primeiro <p> do art. 73-A até antes do <p> do art. 74.
    const trecho = await fixture("normas-lei-8213-remissoes.html").text();
    const anteriores = html(...Array.from({ length: 73 }, (_, i) => `Art. ${i + 1}. Texto anterior.`));
    const { artigos, dispositivos } = separarArtigos(anteriores + trecho + html("Art. 74. Texto seguinte."), { url: "u", minimoDeArtigos: 74 });
    expect(artigos).toBe(74);
    expect(dispositivos.filter((d) => d.dispositivo === "art73-A")).toEqual([
      expect.objectContaining({ texto: "No caso de salário-maternidade pago diretamente pela Previdência Social, o benefício será concedido no prazo de até 30 (trinta) dias, a contar do requerimento administrativo." }),
    ]);
    expect(dispositivos.find((d) => d.dispositivo === "art73-A_par3")?.texto).toContain("Lei nº 15.415, de 25/5/2026");
    expect(dispositivos.some((d) => /^art73-[B-H](?:_|$)/.test(d.dispositivo))).toBe(false);
    expect(dispositivos.at(-1)).toMatchObject({ dispositivo: "art74", texto: "Texto seguinte." });
  });

  test("só remissões ficam de fora também em parágrafos e incisos, mesmo antes da redação com texto", () => {
    const { artigos, dispositivos } = separarArtigos(
      html(
        "Art. 1º (Vide Lei nº 15.371, de 31/3/2026)",
        "Art. 1º-A. (Vide Lei nº 15.371, de 31/3/2026)",
        "Art. 1º-A. Texto normativo. (Vide Lei nº 15.371, de 31/3/2026)",
        "§ 1º (Vide Lei nº 15.371, de 31/3/2026)",
        "§ 1º Texto do parágrafo.",
        "I - (Vide Lei nº 15.371, de 31/3/2026)",
        "I - Texto do inciso.",
        "II - (Vide Lei nº 15.371, de 31/3/2026)",
        "Art. 2º (Vide Lei nº 15.371, de 31/3/2026)",
        "Texto normativo em outro parágrafo.",
        "Art. 3º (Vide Lei nº 15.371, de 31/3/2026)",
      ),
      { url: "u", minimoDeArtigos: 3 },
    );
    expect(artigos).toBe(3);
    expect(dispositivos.map((d) => d.dispositivo)).toEqual(["art1-A", "art1-A_par1", "art1-A_par1_inc1", "art2"]);
    expect(dispositivos[0]?.texto).toBe("Texto normativo. (Vide Lei nº 15.371, de 31/3/2026)");
    expect(dispositivos.at(-1)?.texto).toBe("(Vide Lei nº 15.371, de 31/3/2026) Texto normativo em outro parágrafo.");
  });

  test("o decreto que aprova o código vem antes; artigos revogados em bloco; o 'l' no lugar do 1", () => {
    const clt = html(
      "DECRETO-LEI Nº 5.452, DE 1º DE MAIO DE 1943",
      "Art. 1º Fica aprovada a Consolidação das Leis do Trabalho, que a este decreto-lei acompanha.",
      "Art. 2º O presente decreto-lei entrará em vigor em 10 de novembro de 1943.",
      "CONSOLIDAÇÃO DAS LEIS DO TRABALHO",
      "Art. 1º Esta Consolidação estatui as normas que regulam as relações individuais e coletivas de trabalho.",
      "Art. 2º Considera-se empregador a empresa.",
      "§ 1º Equiparam-se ao empregador os profissionais liberais.",
      "§ 2º-A (Revogado pela Lei nº 13.467, de 13/7/2017)",
      "Arts. 3 a 5. (Revogados pelo Decreto-Lei nº 926, de 10/10/1969)",
      "Art. 6º Não se distingue entre o trabalho realizado no estabelecimento do empregador e o executado no domicílio do empregado:",
      "XI-A - inciso com letra.",
      "Seção II",
      "Art. 7º Artigo sete.",
      "Art. 7º-A. Artigo com letra.",
      // Como o CP escreve os incluídos entre o 359-M e o 359-N.
      "Art. 7º-A-A. Artigo com duas letras.",
      "Art. 8º Oito.",
      "Art. 9º Nove.",
      "Art. l0. Artigo com o número digitado errado.",
    );
    const { artigos, dispositivos } = separarArtigos(clt, { url: "u", minimoDeArtigos: 10 });
    expect(artigos).toBe(10);
    const de = (id: string) => dispositivos.find((d) => d.dispositivo === id);
    expect(de("art1")?.texto).toBe("Esta Consolidação estatui as normas que regulam as relações individuais e coletivas de trabalho.");
    expect(de("art2_par2-A")).toMatchObject({ texto: "(Revogado pela Lei nº 13.467, de 13/7/2017)", revogado: true });
    expect([3, 4, 5].map((n) => de(`art${n}`))).toEqual(
      [3, 4, 5].map((n) => ({ dispositivo: `art${n}`, texto: "(Revogados pelo Decreto-Lei nº 926, de 10/10/1969)", revogado: true, desde: null, ate: null, url: "u" })),
    );
    expect(de("art6_inc11-A")?.texto).toBe("inciso com letra.");
    expect(de("art7-A")?.texto).toBe("Artigo com letra.");
    expect(de("art7-A-A")?.texto).toBe("Artigo com duas letras.");
    expect(de("art10")?.texto).toBe("Artigo com o número digitado errado.");
  });

  test("o que continua o dispositivo em outro parágrafo entra nele; título, rubrica e data, não", () => {
    const { dispositivos } = separarArtigos(
      html(
        "Art. 1º Será obrigatório exame médico, por conta do empregador:",
        // Hífen invisível antes do inciso, como na CLT, art. 168.
        "­­I - na admissão;",
        "Art. 2º Ao advogado serão devidos honorários de sucumbência, fixados entre o mínimo de 5% (cinco por",
        // A frase partida em dois parágrafos, como na CLT, art. 791-A.
        "cento) sobre o valor que resultar da liquidação da sentença.",
        "Art. 3º Para efeito da jurisdição, o território nacional é dividido em regiões:",
        "1ª Região – Estado do Rio de Janeiro;",
        "12ª Região – Estado de Santa Catarina.",
        "Art. 4º O fator é o seguinte:",
        "Inverso do índice relativo à renda per capita da entidade participante:",
        "Até 0,0045 .................................................................................. 0,4",
        "Art. 5º O presidente fará aos jurados a seguinte exortação:",
        "Em nome da lei, concito-vos a examinar esta causa com imparcialidade.",
        "§ 1º Os quesitos serão formulados na seguinte redação:",
        "O jurado absolve o acusado?",
        "Dos Deveres dos Responsáveis Legais de Menores e dos Empregadores.",
        "Feminicídio (Nome jurídico acrescido pela Lei nº 13.104, de 9/3/2015)",
        "Art. 6º Revogam-se as disposições em contrário.",
        "Rio de Janeiro, 1º de maio de 1943; 122º da Independência e 55º da República.",
      ),
      { url: "u", minimoDeArtigos: 6 },
    );
    const texto = (id: string) => dispositivos.find((d) => d.dispositivo === id)?.texto;
    expect(texto("art1_inc1")).toBe("na admissão;");
    expect(texto("art2")).toBe("Ao advogado serão devidos honorários de sucumbência, fixados entre o mínimo de 5% (cinco por cento) sobre o valor que resultar da liquidação da sentença.");
    expect(texto("art3")).toBe("Para efeito da jurisdição, o território nacional é dividido em regiões: 1ª Região – Estado do Rio de Janeiro; 12ª Região – Estado de Santa Catarina.");
    expect(texto("art4")).toBe(
      "O fator é o seguinte: Inverso do índice relativo à renda per capita da entidade participante: Até 0,0045 .................................................................................. 0,4",
    );
    expect(texto("art5")).toBe("O presidente fará aos jurados a seguinte exortação: Em nome da lei, concito-vos a examinar esta causa com imparcialidade.");
    expect(texto("art5_par1")).toBe("Os quesitos serão formulados na seguinte redação: O jurado absolve o acusado?");
    expect(texto("art6")).toBe("Revogam-se as disposições em contrário.");
  });

  test("separação incoerente: erro, para a norma não entrar pela metade", () => {
    const separar = (minimo: number, ...p: string[]) => () => separarArtigos(html(...p), { url: "u", minimoDeArtigos: minimo });
    // Pulou um artigo.
    expect(separar(3, "Art. 1º Um.", "Art. 3º Três.")).toThrow(ErroNormas);
    // O mesmo artigo duas vezes.
    expect(separar(2, "Art. 1º Um.", "Art. 2º Dois.", "Art. 2º Dois de novo.")).toThrow(ErroNormas);
    // Repetições com texto normativo continuam sendo incoerentes, inclusive com remissão junto do texto.
    expect(separar(2, "Art. 1º Um.", "Art. 1º-A. Um-A.", "Art. 1º-A. Outro texto. (Vide Lei nº 15.371, de 31/3/2026)", "Art. 2º Dois.")).toThrow("o dispositivo art1-A aparece duas vezes");
    expect(separar(1, "Art. 1º Um.", "§ 1º Um.", "§ 1º Outro.")).toThrow("o dispositivo art1_par1 aparece duas vezes");
    // Nem o reinício do código apaga uma repetição no decreto que o aprova.
    expect(separar(2, "Art. 1º Decreto.", "Art. 1º-A. Um-A.", "Art. 1º-A. Outro texto.", "Art. 1º Código.", "Art. 2º Dois.")).toThrow("o dispositivo art1-A aparece duas vezes");
    // Recomeçou do 1 depois de muitos artigos: não é o decreto que aprova o código.
    expect(separar(2, "Art. 1º Um.", "Art. 2º Dois.", "Art. 3º Três.", "Art. 4º Quatro.", "Art. 1º Um de novo.", "Art. 2º Dois de novo.")).toThrow(ErroNormas);
    // Menos artigos do que a fonte tinha na conferência: texto cortado.
    expect(separar(119, "Art. 1º Um.", "Art. 2º Dois.")).toThrow(ErroNormas);
    // Citação aberta que não fecha.
    expect(separar(1, "Art. 1º Dê-se a seguinte redação:", '"Art. 5º Texto citado.', "Art. 2º Dois.")).toThrow(ErroNormas);
  });

  test("baixa o texto compilado; fonte fora do ar é erro", async () => {
    const pedidos: string[] = [];
    const fetchFalso = (async (url: string) => {
      pedidos.push(String(url));
      return new Response("<html></html>");
    }) as unknown as typeof fetch;
    expect(await baixarTextoCompilado("https://normas.leg.br/api/public/binario/c/texto", { fetch: fetchFalso })).toBe("<html></html>");
    expect(pedidos).toEqual(["https://normas.leg.br/api/public/binario/c/texto"]);
    await expect(baixarTextoCompilado("https://normas.leg.br/x", { fetch: (async () => new Response("", { status: 404 })) as unknown as typeof fetch })).rejects.toBeInstanceOf(ErroNormas);
  });
});
