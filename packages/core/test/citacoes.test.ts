import { describe, expect, test } from "bun:test";
import { citacaoDaBaseLegal, extrairCitacoes } from "../src/citacoes.ts";

const chaves = (texto: string) => extrairCitacoes(texto).map((c) => c.chave);

describe("a base legal como a citação espera", () => {
  const daBase = (texto: string) => chaves(citacaoDaBaseLegal(texto));

  test("a norma antes ou depois do artigo, como a tabela e a IA escrevem", () => {
    expect(daBase("CPC, art. 335")).toEqual(["dispositivo:CPC:art335"]);
    expect(daBase("CPC, art. 1.003, § 5º")).toEqual(["dispositivo:CPC:art1003_par5"]);
    expect(daBase("art. 477, § 1º, CPC")).toEqual(["dispositivo:CPC:art477_par1"]);
    expect(daBase("art. 1.023, CPC")).toEqual(["dispositivo:CPC:art1023"]);
    expect(daBase("CLT, art. 897-A")).toEqual(["dispositivo:CLT:art897-A"]);
    expect(daBase("Lei 9.099/1995, art. 42, § 2º")).toEqual(["dispositivo:LEI-9099-1995:art42_par2"]);
    expect(daBase("Código de Processo Civil, art. 219")).toEqual(["dispositivo:CPC:art219"]);
    expect(daBase("art 335 cpc")).toEqual(["dispositivo:CPC:art335"]);
  });

  test("mais de um artigo vira uma citação para cada", () => {
    expect(daBase("CPC, arts. 350 e 351")).toEqual(["dispositivo:CPC:art350", "dispositivo:CPC:art351"]);
  });

  test("a citação concorda com a lei, porque aparece na tela", () => {
    expect(citacaoDaBaseLegal("CPC, art. 335")).toBe("art. 335 do CPC");
    expect(citacaoDaBaseLegal("CLT, art. 897")).toBe("art. 897 da CLT");
    expect(citacaoDaBaseLegal("Lei 9.099/1995, art. 42")).toBe("art. 42 da Lei 9.099/1995");
    expect(citacaoDaBaseLegal("Constituição Federal, art. 5º")).toBe("art. 5º da Constituição Federal");
  });

  test("o que já está no jeito da citação fica como está", () => {
    expect(citacaoDaBaseLegal("art. 5º, LV, da CF")).toBe("art. 5º, LV, da CF");
    expect(daBase("Súmula 297 do STJ")).toEqual(["sumula:STJ:297"]);
  });

  test("texto sem artigo de lei não vira citação nenhuma", () => {
    for (const t of ["", "  ", "15 dias", "CPC", "contrato", "art. 12"]) expect(citacaoDaBaseLegal(t)).toBe("");
  });
});

describe("citações na peça", () => {
  test("súmulas, com ou sem nº, com 'do' ou barra, e a vinculante do STF", () => {
    const texto =
      "Aplica-se a Súmula 297 do STJ. Também a Súmula nº 479/STJ e a súmula n. 7 do STJ. " +
      "A Súmula Vinculante 13 veda o nepotismo, e a Súmula Vinculante nº 37 do STF também se aplica. Ver ainda a Súmula 331 do TST.";
    expect(chaves(texto)).toEqual(["sumula:STJ:297", "sumula:STJ:479", "sumula:STJ:7", "sumula_vinculante:STF:13", "sumula_vinculante:STF:37", "sumula:TST:331"]);
  });

  test("temas repetitivos do STJ e de repercussão geral do STF", () => {
    const texto =
      "Conforme o Tema 1.031 do STJ e o Tema Repetitivo nº 952/STJ. No STF, o Tema 69 da Repercussão Geral e o Tema nº 1.046 do STF.";
    expect(chaves(texto)).toEqual(["tema:STJ:1031", "tema:STJ:952", "tema:STF:69", "tema:STF:1046"]);
  });

  test("artigos de lei, com parágrafo e inciso, pelo nome ou pela sigla da norma", () => {
    const texto = [
      "Nos termos do art. 186 do CC e do art. 927, parágrafo único, do Código Civil,",
      "e do art. 5º, inciso X, da Constituição Federal, cabe indenização.",
      "A tutela segue o artigo 300 do CPC; os honorários, o art. 85, § 11, do CPC/2015; os embargos, o art. 1.022 do Código de Processo Civil.",
      "O fornecedor responde pelo art. 14 do CDC. O acesso à informação está no art. 8º, § 3º, III, da Lei nº 12.527/2011,",
      "e o benefício no art. 59 da Lei 8.213/91.",
    ].join(" ");
    expect(chaves(texto)).toEqual([
      "dispositivo:CC:art186",
      "dispositivo:CC:art927_par1u",
      "dispositivo:CF:art5_inc10",
      "dispositivo:CPC:art300",
      "dispositivo:CPC:art85_par11",
      "dispositivo:CPC:art1022",
      "dispositivo:CDC:art14",
      "dispositivo:LEI-12527-2011:art8_par3_inc3",
      "dispositivo:LEI-8213-1991:art59",
    ]);
  });

  test("precedentes pela classe e número, com a UF quando vem", () => {
    const texto =
      "Ver o REsp 1.737.412/SE, o AgInt no AREsp nº 1.234.567/SC e o AgRg no REsp 1.111.111. " +
      "No STF, o RE 574.706 e a ADI 3.159; o HC 126.292/SP também.";
    expect(chaves(texto)).toEqual([
      "precedente:REsp:1737412",
      "precedente:AgInt no AREsp:1234567",
      "precedente:AgRg no REsp:1111111",
      "precedente:RE:574706",
      "adi:STF:3159",
      "precedente:HC:126292",
    ]);
  });

  test("controle concentrado do STF com a chave do acervo (a do BNP), e o recurso interno segue como acórdão", () => {
    const texto = "Nos termos da ADI 4.277/DF, da ADC nº 43, da ADO 26 e da ADPF 132; o AgRg no RE 1.234 não.";
    expect(chaves(texto)).toEqual(["adi:STF:4277", "adc:STF:43", "ado:STF:26", "adpf:STF:132", "precedente:AgRg no RE:1234"]);
    expect(extrairCitacoes(texto).map((c) => c.tipo)).toEqual(["precedente", "precedente", "precedente", "precedente", "precedente"]);
  });

  test("OJ de tribunal regional pela sigla do tribunal", () => {
    const texto = "Aplica-se a OJ 10 do TRT12, a Orientação Jurisprudencial nº 3 do TJSC e a OJ 7/TRT-12; a OJ 394 da SBDI-1 segue do TST.";
    expect(chaves(texto)).toEqual(["oj:TRT12:10", "oj:TJSC:3", "oj:TRT12:7", "oj:SBDI-1:394"]);
  });

  test("número CNJ só com o dígito verificador certo, e OJ da SBDI do TST", () => {
    const texto =
      // O primeiro tem o dígito verificador errado (56; o certo é 32): é digitação, não processo.
      "Como decidido nos autos 5001234-56.2024.8.24.0038 e no processo 0000001-26.2020.5.12.0001, " +
      "aplica-se a OJ 394 da SBDI-1 e a OJ nº 142 da SBDI-2.";
    expect(chaves(texto)).toEqual([
      "processo:00000012620205120001",
      "oj:SBDI-1:394",
      "oj:SBDI-2:142",
    ]);
  });

  test("artigo sem a norma não vira citação: não há o que conferir", () => {
    expect(chaves("Como dispõe o art. 5º, o prazo é de quinze dias, e o item 3 do contrato prevê multa.")).toEqual([]);
    expect(chaves("Os arts. 186 e 927 tratam do dano, e o art. 5º, conforme a doutrina, também.")).toEqual([]);
    expect(chaves("O contrato, art. 5º, prevê multa. A cláusula 3, art. 2, diz o mesmo.")).toEqual([]);
  });

  test("a norma antes do artigo: 'CPC, art. 9.999' e 'Lei 8.078/90, art. 99'", () => {
    const texto =
      "Aplica-se o CPC, art. 9.999, e também o CPC, art. 1.003, § 5º. A CF, art. 5º, LV, garante o contraditório. " +
      "O fornecedor responde (Lei 8.078/90, art. 99; Lei nº 8.078/1990, art. 14).";
    expect(chaves(texto)).toEqual([
      "dispositivo:CPC:art9999",
      "dispositivo:CPC:art1003_par5",
      "dispositivo:CF:art5_inc55",
      "dispositivo:LEI-8078-1990:art99",
      "dispositivo:LEI-8078-1990:art14",
    ]);
    expect(extrairCitacoes("Nos termos do CPC, art. 9.999, decide-se.")[0]).toMatchObject({ trecho: "CPC, art. 9.999", inicio: 14 });
  });

  test("a norma depois do artigo, só com a vírgula: 'art. 9.999, CPC'", () => {
    expect(chaves("Conforme o art. 9.999, CPC, e o art. 477, § 1º, CPC, e o art. 927, parágrafo único, CC.")).toEqual([
      "dispositivo:CPC:art9999",
      "dispositivo:CPC:art477_par1",
      "dispositivo:CC:art927_par1u",
    ]);
    expect(extrairCitacoes("Conforme o art. 9.999, CPC, decide-se.")[0]).toMatchObject({ trecho: "art. 9.999, CPC", inicio: 11 });
  });

  test("só com a vírgula, a palavra comum não é norma: 'constituição em mora' não é a Constituição", () => {
    expect(chaves("Conforme o art. 397, constituição em mora do devedor, e o ato de constituição, art. 3º, prevê.")).toEqual([]);
    expect(chaves("A Constituição, art. 5º, e o Código Civil, art. 186.")).toEqual(["dispositivo:CF:art5", "dispositivo:CC:art186"]);
  });

  test("o inciso em minúscula, antes do 'da', continua inciso", () => {
    expect(chaves("Pelo art. 5º, x, da CF.")).toEqual(["dispositivo:CF:art5_inc10"]);
  });

  test("a palavra depois do inciso não vira inciso: 'CPC, art. 300, civil' é o art. 300", () => {
    const [c] = extrairCitacoes("Pelo CPC, art. 300, civil e processualmente.");
    expect(c).toMatchObject({ chave: "dispositivo:CPC:art300", trecho: "CPC, art. 300" });
  });

  test("mais de um artigo de uma vez: cada um vira uma citação, com a sua chave", () => {
    expect(chaves("Nos termos dos arts. 186 e 927 do CC, e dos artigos 14, 18 e 20 do Código de Defesa do Consumidor.")).toEqual([
      "dispositivo:CC:art186",
      "dispositivo:CC:art927",
      "dispositivo:CDC:art14",
      "dispositivo:CDC:art18",
      "dispositivo:CDC:art20",
    ]);
    expect(chaves("Ver os arts. 1.022, 1.023 e 1.025-A da Lei nº 13.105/2015.")).toEqual([
      "dispositivo:LEI-13105-2015:art1022",
      "dispositivo:LEI-13105-2015:art1023",
      "dispositivo:LEI-13105-2015:art1025-A",
    ]);
    // O trecho é o grupo inteiro: é como está escrito, e a marca da lei vai depois da norma.
    const grupo = extrairCitacoes("Pelos arts. 186 e 927 do CC, indeniza.");
    expect(grupo.map((c) => [c.trecho, c.inicio])).toEqual([
      ["arts. 186 e 927 do CC", 6],
      ["arts. 186 e 927 do CC", 6],
    ]);
  });

  test("intervalos numéricos expandem até vinte artigos, com o trecho e a posição do grupo", () => {
    const trecho = "arts. 186 a 188 do CC";
    expect(extrairCitacoes(`Pelos ${trecho}, indeniza.`)).toEqual([186, 187, 188].map((art) => ({
      tipo: "dispositivo", chave: `dispositivo:CC:art${art}`, trecho, inicio: 6,
    })));
    expect(chaves("arts. 1 a 20 do CC")).toEqual(Array.from({ length: 20 }, (_, i) => `dispositivo:CC:art${i + 1}`));
    expect(chaves("arts. 1.003 a 1.005 e 1.007 do CPC")).toEqual([
      "dispositivo:CPC:art1003", "dispositivo:CPC:art1004", "dispositivo:CPC:art1005", "dispositivo:CPC:art1007",
    ]);
  });

  test("intervalos acima do teto, invertidos ou com letra preservam só os extremos", () => {
    for (const [trecho, ids] of [
      ["arts. 1 a 21 do CC", ["art1", "art21"]],
      ["arts. 188 a 186 do CC", ["art188", "art186"]],
      ["arts. 73-A a 73-H do CC", ["art73-A", "art73-H"]],
      ["arts. 73 a 75-A do CC", ["art73", "art75-A"]],
      ["arts. 73-A a 75 do CC", ["art73-A", "art75"]],
    ] as const) {
      expect(extrairCitacoes(`Pelos ${trecho}, decide-se.`)).toEqual(ids.map((id) => ({
        tipo: "dispositivo", chave: `dispositivo:CC:${id}`, trecho, inicio: 6,
      })));
    }
  });

  test("o 'a' só liga números de artigo, e intervalo sem norma não é citação", () => {
    for (const texto of ["art.", "arts. 186 a 188", "arts. 186 a seguir do CC", "arts. a 188 do CC"]) {
      expect(chaves(texto)).toEqual([]);
    }
  });

  test("a norma antes da lista vale para todos os artigos, com o trecho e a posição do grupo", () => {
    for (const [trecho, ids, norma] of [
      ["CC, arts. 186 e 927", ["art186", "art927"], "CC"],
      ["CPC, arts. 9º, 10 e 11", ["art9", "art10", "art11"], "CPC"],
      ["CPC, arts. 1.003 a 1.005", ["art1003", "art1004", "art1005"], "CPC"],
      ["Lei nº 8.078/1990, artigos 14, 18 e 20", ["art14", "art18", "art20"], "LEI-8078-1990"],
      ["CLT, arts. 897-A e 899", ["art897-A", "art899"], "CLT"],
    ] as const) {
      expect(extrairCitacoes(`Pelo ${trecho}, decide-se.`)).toEqual(ids.map((id) => ({
        tipo: "dispositivo", chave: `dispositivo:${norma}:${id}`, trecho, inicio: 5,
      })));
    }
    expect(chaves("constituição, arts. 9 e 10; contrato, arts. 5 e 6")).toEqual([]);
    expect(chaves("CC, arts. 186 e 927; CPC, arts. 9º, 10 e 11; art. 5º da CF")).toEqual([
      "dispositivo:CC:art186", "dispositivo:CC:art927", "dispositivo:CPC:art9", "dispositivo:CPC:art10", "dispositivo:CPC:art11", "dispositivo:CF:art5",
    ]);
  });

  test("'ambos do' liga a norma à lista inteira", () => {
    const trecho = "arts. 186 e 927, ambos do CC";
    expect(extrairCitacoes(`Pelos ${trecho}, indeniza.`)).toEqual([186, 927].map((art) => ({
      tipo: "dispositivo", chave: `dispositivo:CC:art${art}`, trecho, inicio: 6,
    })));
    expect(chaves("artigos 186 e 927, ambos do Código Civil")).toEqual(["dispositivo:CC:art186", "dispositivo:CC:art927"]);
    expect(chaves("arts. 5º e 6º, ambos da CF")).toEqual(["dispositivo:CF:art5", "dispositivo:CF:art6"]);
    expect(chaves("arts. 186 e 927, ambos aplicáveis ao dano; art. 5º")).toEqual([]);
  });

  test("artigos seguidos de normas diferentes não se misturam", () => {
    expect(chaves("Pelo art. 5º da CF, art. 6º do CDC, e pelo art. 186 do CC, art. 927 do CPC.")).toEqual([
      "dispositivo:CF:art5",
      "dispositivo:CDC:art6",
      "dispositivo:CC:art186",
      "dispositivo:CPC:art927",
    ]);
  });

  test("o tema do TST é o IRR, com a chave que o acervo guarda", () => {
    const texto = "Conforme o Tema 12 do TST e o Tema Repetitivo nº 1.023/TST.";
    expect(chaves(texto)).toEqual(["irr:TST:12", "irr:TST:1023"]);
    expect(extrairCitacoes(texto).map((c) => c.trecho)).toEqual(["Tema 12 do TST", "Tema Repetitivo nº 1.023/TST"]);
  });

  test("código revogado citado pelo ano antigo tem sigla própria: o artigo não é o do código atual", () => {
    expect(chaves("Nos termos do art. 159 do CC/16 e do art. 282 do CPC/73, e ainda do art. 300 do CPC/2015 e do art. 5º da CF/88.")).toEqual([
      "dispositivo:CC-1916:art159",
      "dispositivo:CPC-1973:art282",
      "dispositivo:CPC:art300",
      "dispositivo:CF:art5",
    ]);
  });

  test("milhares de espaços depois de um artigo solto, de uma súmula ou de um recurso não travam a leitura", () => {
    const muitos = " ".repeat(20_000);
    const texto =
      `art. 5${muitos}\nSúmula${muitos}7 do STJ e o REsp${muitos}1 e a Lei nº 8.213${muitos}/91` +
      `\nCPC,${muitos}art. 5 e arts. 1${muitos}e 2${muitos}e 3 e art. 9,${muitos}CPC e Tema${muitos}5 do TST`;
    const inicio = performance.now();
    chaves(texto);
    expect(performance.now() - inicio).toBeLessThan(500);
  });
});
