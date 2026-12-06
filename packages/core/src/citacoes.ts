/**
 * As citações de uma peça (súmulas, temas, precedentes, artigos de lei e
 * números de processo), achadas no texto para conferir no acervo. Achar não é
 * conferir: a chave diz o que procurar, não se existe.
 */

import { lerCnj } from "./cnj.ts";

/** "irr": o tema de recurso repetitivo do TST ("Tema 12 do TST"), que o acervo guarda como "irr:TST:12". */
export type TipoDeCitacao = "sumula" | "sumula_vinculante" | "tema" | "irr" | "dispositivo" | "precedente" | "processo" | "oj";

export interface Citacao {
  tipo: TipoDeCitacao;
  /** A forma única de procurar no acervo: "sumula:STJ:297". */
  chave: string;
  /** Como está escrito na peça. */
  trecho: string;
  /** Posição do trecho no texto. */
  inicio: number;
}

/** "nº", "n.", "n°", "no": o que vem antes do número, quando vem. */
// Espaços sempre com teto ({0,3}): "art. 5" seguido de milhares de espaços não pode travar o servidor.
const NUMERO = String.raw`(?:n[º°o]?\.?\s{0,3})?(\d[\d.]*)`;
const TRIBUNAL = String.raw`(STF|STJ|TST|TSE|STM|TJ[A-Z]{2,3}|TRT-?\d{1,2}|TRF-?\d)`;

const SUMULA = new RegExp(String.raw`s[úu]mula(\s+vinculante)?\s+${NUMERO}(?:\s{0,3}(?:do|da|\/)\s{0,3}${TRIBUNAL})?`, "giu");

/** "Tema 1.031 do STJ", "Tema Repetitivo nº 952/STJ", "Tema 69 da Repercussão Geral" (do STF) e "Tema 12 do TST" (o IRR). */
const TEMA = new RegExp(String.raw`tema\s+(?:repetitivo\s+)?${NUMERO}\s{0,3}(?:(?:do|\/)\s{0,3}(STJ|STF|TST)|da\s+repercuss[ãa]o\s+geral)`, "giu");

/**
 * "REsp 1.737.412/SE", "AgInt no AREsp nº 1.234.567/SC", "ADI 3.159". Sem a bandeira "i": "re" e "ms" minúsculos são palavras.
 * O recurso interno ("AgInt no") entra na mesma leitura, para o AREsp de dentro não virar outra citação.
 */
const PRECEDENTE =
  /\b((?:(?:AgInt|AgRg|EDcl|EDv|EAREsp|EREsp)\s+no\s+)?(?:AREsp|EREsp|REsp|ARE|RE|ADI|ADC|ADO|ADPF|RHC|HC|RMS|MS|CC|Rcl|AI))\s{0,3}(?:n[º°o]?\.?\s{0,3})?(\d{1,3}(?:\.\d{3})+|\d+)(?:\s{0,3}\/\s{0,3}([A-Z]{2})\b)?/gu;

const CNJ = /\b\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}\b/gu;

/** O controle concentrado do STF: a chave é a do acervo ("adi:STF:4277"), como o BNP guarda. */
const CONTROLE_CONCENTRADO = new Set(["ADI", "ADC", "ADO", "ADPF"]);

/** "OJ 394 da SBDI-1", "Orientação Jurisprudencial nº 142 da SDI-2" (TST); "OJ 10 do TRT12", "OJ 3 do TJSC" (tribunais regionais). */
const OJ = /\b(?:OJ|orienta[çc][ãa]o\s+jurisprudencial)\s+(?:n[º°o]?\.?\s{0,3})?(\d+)(?:\s+da\s+S(?:B)?DI-?([12])\b|\s{0,3}(?:d[oa]\s{1,3}|\/\s{0,3})(TJ[A-Z]{2,3}|TRT-?\d{1,2}|TRF-?\d)\b)/giu;

/**
 * O nome ou a sigla da norma, e a sigla na chave. Os códigos revogados citados pelo ano antigo
 * ("CPC/73", "CC/16") vêm antes dos atuais e ganham sigla própria: o artigo não corresponde.
 * "CPC" antes de "CPP" antes de "CP"; "Lei nº 12.527/2011" fica para o fim.
 */
const NORMAS: readonly [string, string][] = [
  [String.raw`CPC\/(?:73|1973)|c[óo]digo\s+de\s+processo\s+civil\s+de\s+1973`, "CPC-1973"],
  [String.raw`CC\/(?:16|1916)|c[óo]digo\s+civil\s+de\s+1916`, "CC-1916"],
  [String.raw`constitui[çc][ãa]o(?:\s+federal|\s+da\s+rep[úu]blica)?|CF(?:\/88)?(?!\/\d)|CRFB(?:\/88)?(?!\/\d)`, "CF"],
  [String.raw`c[óo]digo\s+de\s+processo\s+civil|CPC(?:\/2015|\/15)?(?!\/\d)`, "CPC"],
  [String.raw`c[óo]digo\s+de\s+processo\s+penal|CPP`, "CPP"],
  [String.raw`c[óo]digo\s+civil|CC(?:\/2002|\/02)?(?!\/\d)|CCB`, "CC"],
  [String.raw`c[óo]digo\s+de\s+defesa\s+do\s+consumidor|CDC`, "CDC"],
  [String.raw`c[óo]digo\s+tribut[áa]rio\s+nacional|CTN`, "CTN"],
  [String.raw`c[óo]digo\s+penal|CP`, "CP"],
  [String.raw`consolida[çc][ãa]o\s+das\s+leis\s+do\s+trabalho|CLT`, "CLT"],
  [String.raw`LINDB|lei\s+de\s+introdu[çc][ãa]o\s+[àa]s\s+normas\s+do\s+direito\s+brasileiro`, "LINDB"],
];
const NORMA = String.raw`(${NORMAS.map(([re]) => `(?:${re})`).join("|")}|lei\s+(?:complementar\s+)?(?:n[º°o]?\.?\s{0,3})?(\d[\d.]*)\s{0,3}\/\s{0,3}(\d{2,4}))(?![\p{L}\d])`;

/** O número do artigo, com a letra ("897-A"), o parágrafo e o inciso, quando vêm. */
const PARTES_DO_ARTIGO =
  String.raw`(\d[\d.]*)\s{0,3}(?:º|°|o\b)?(?:-([A-Z]))?` +
  String.raw`(?:\s{0,3},\s{0,3}(?:§\s{0,3}(\d+)\s{0,3}º?|par[áa]grafo\s{1,3}([úu]nico|\d+)\s{0,3}º?))?` +
  String.raw`((?:\s{0,3},\s{0,3}(inc(?:iso)?\.?\s{0,3})?([IVXLC]+)(?![\p{L}\d])))?`;

/**
 * "art. 927, parágrafo único, do Código Civil", "art. 8º, § 3º, III, da Lei nº 12.527/2011"
 * e, só com a vírgula, "art. 477, § 1º, CPC". Sem a norma ao lado não entra: "o art. 5º"
 * sozinho não diz de qual lei.
 */
const DISPOSITIVO = new RegExp(String.raw`\bart(?:igo)?\.?\s{0,3}${PARTES_DO_ARTIGO}\s{0,3}(?:,?\s{0,3}(d[oa])\s{1,3}|,\s{0,3})${NORMA}`, "giu");

/** A norma antes do artigo: "CPC, art. 1.003, § 5º", "Lei nº 8.078/1990, art. 14". */
const NORMA_E_DISPOSITIVO = new RegExp(String.raw`(?<![\p{L}\d])${NORMA}\s{0,3},\s{0,3}art(?:igo)?\.?\s{0,3}${PARTES_DO_ARTIGO}`, "giu");

/** Um número da lista de artigos: "186", "1.025-A". */
const NUMERO_DA_LISTA = String.raw`(\d[\d.]*)\s{0,3}(?:º|°|o\b)?(?:-([A-Z]))?`;
const LISTA_DE_ARTIGOS = String.raw`\bart(?:igo)?s?\.?\s{0,3}((?:\d[\d.]*\s{0,3}(?:º|°|o\b)?(?:-[A-Z])?)(?:\s{0,3}(?:,\s{0,3}(?:e\s{1,3})?|[ea]\s{1,3})\d[\d.]*\s{0,3}(?:º|°|o\b)?(?:-[A-Z])?)+)`;
/** Mais de um artigo de uma vez: "arts. 186 e 927 do CC", "arts. 186 a 188 do CC". */
const DISPOSITIVOS = new RegExp(
  LISTA_DE_ARTIGOS + String.raw`\s{0,3},?\s{0,3}(?:ambos\s{1,3})?d[oa]\s{1,3}${NORMA}`,
  "giu",
);
/** A norma antes da lista: "CC, arts. 186 e 927", "CPC, arts. 9º, 10 e 11". */
const NORMA_E_DISPOSITIVOS = new RegExp(String.raw`(?<![\p{L}\d])${NORMA}\s{0,3},\s{0,3}${LISTA_DE_ARTIGOS}`, "giu");
const UM_DA_LISTA = new RegExp(NUMERO_DA_LISTA, "giu");
const MAX_ARTIGOS_POR_INTERVALO = 20;

const ROMANOS: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100 };
const arabico = (romano: string) =>
  [...romano.toUpperCase()].reduce((total, c, i, letras) => {
    const valor = ROMANOS[c]!;
    return total + (valor < (ROMANOS[letras[i + 1] ?? ""] ?? 0) ? -valor : valor);
  }, 0);

function siglaDaNorma(nome: string, numero?: string, ano?: string): string {
  if (numero && ano) return `LEI-${semPontos(numero)}-${ano.length === 2 ? (Number(ano) > 30 ? "19" : "20") + ano : ano}`;
  return NORMAS.find(([re]) => new RegExp(`^(?:${re})$`, "iu").test(nome))![1];
}

const semPontos = (n: string) => String(Number(n.replace(/\./g, "")));
const tribunal = (t: string) => t.toUpperCase().replace("-", "");

const NORMA_SOLTA = new RegExp(String.raw`(?<![\p{L}\d])${NORMA}`, "iu");

/** Como no LexML: "art927_par1u" (parágrafo único), "art8_par3_inc3" (inciso em arábico). */
function idDoDispositivo(art: string, letra?: string, par?: string, parNome?: string, inc?: string): string {
  const paragrafo = par ?? (parNome && /nico$/i.test(parNome) ? "1u" : parNome);
  return `art${semPontos(art)}${letra ? `-${letra.toUpperCase()}` : ""}${paragrafo ? `_par${paragrafo}` : ""}${inc ? `_inc${arabico(inc)}` : ""}`;
}

/** Expande só intervalos numéricos crescentes dentro do teto; os demais mantêm os extremos. */
function idsDaLista(lista: string): string[] {
  const ids: string[] = [];
  let anterior: RegExpMatchArray | undefined;
  for (const n of lista.matchAll(UM_DA_LISTA)) {
    if (anterior && !anterior[2] && !n[2] && lista.slice(anterior.index! + anterior[0].length, n.index).trim().toLowerCase() === "a") {
      const de = Number(semPontos(anterior[1]!));
      const ate = Number(semPontos(n[1]!));
      if (ate > de && ate - de + 1 <= MAX_ARTIGOS_POR_INTERVALO) {
        for (let passo = 1; passo < ate - de; passo++) ids.push(idDoDispositivo(String(de + passo)));
      }
    }
    ids.push(idDoDispositivo(n[1]!, n[2]));
    anterior = n;
  }
  return ids;
}

/** Na norma antes do artigo, nada depois do inciso o confirma: só em maiúsculas, ou com "inc.". "CPC, art. 300, civil" não tem inciso "civil". */
const ehInciso = (inc: string | undefined, prefixo: string | undefined) => !!inc && (!!prefixo || inc === inc.toUpperCase());

const comMaiuscula = (norma: string) => /^\p{Lu}/u.test(norma);

type DispositivoAchado =Citacao & { comPreposicao: boolean };

/**
 * Os artigos de lei, nesta ordem: o artigo e a norma ("art. 14 do CDC",
 * "art. 477, § 1º, CPC"), a lista de artigos ("arts. 186 e 927 do CC") e a norma antes
 * ("CC, arts. 186 e 927", "CPC, art. 1.003"). O que uma leitura achou sai do texto da seguinte: em "art. 5º da CF,
 * art. 6º do CDC", a CF não é a norma do art. 6º. Na lista, cada artigo é uma citação com o
 * mesmo trecho, o grupo inteiro: a marca da lei vai depois da norma, nunca entre os artigos.
 */
function dispositivos(texto: string): DispositivoAchado[] {
  const saida: DispositivoAchado[] = [];
  let resto = texto;
  const tirar = (m: RegExpMatchArray, trecho: string) => (resto = resto.slice(0, m.index) + " ".repeat(trecho.length) + resto.slice(m.index! + trecho.length));
  const chave = (norma: string, numero: string | undefined, ano: string | undefined, id: string) => `dispositivo:${siglaDaNorma(norma.trim(), numero, ano)}:${id}`;

  for (const m of [...resto.matchAll(DISPOSITIVO)]) {
    const [trecho, art, letra, par, parNome, , , inc, preposicao, norma, numero, ano] = m;
    // Só com a vírgula, a norma vem com maiúscula: "art. 397, constituição em mora" não é a Constituição.
    if (!preposicao && !comMaiuscula(norma!)) continue;
    const id = idDoDispositivo(art!, letra, par, parNome, inc);
    saida.push({ tipo: "dispositivo", chave: chave(norma!, numero, ano, id), trecho, inicio: m.index!, comPreposicao: !!preposicao });
    tirar(m, trecho);
  }
  for (const m of [...resto.matchAll(DISPOSITIVOS)]) {
    const [, lista, norma, numero, ano] = m;
    const trecho = texto.slice(m.index!, m.index! + m[0].length);
    for (const id of idsDaLista(lista!)) {
      saida.push({ tipo: "dispositivo", chave: chave(norma!, numero, ano, id), trecho, inicio: m.index!, comPreposicao: true });
    }
    tirar(m, trecho);
  }
  for (const m of [...resto.matchAll(NORMA_E_DISPOSITIVOS)]) {
    const [, norma, numero, ano, lista] = m;
    if (!comMaiuscula(norma!)) continue;
    const trecho = texto.slice(m.index!, m.index! + m[0].trimEnd().length);
    for (const id of idsDaLista(lista!)) {
      saida.push({ tipo: "dispositivo", chave: chave(norma!, numero, ano, id), trecho, inicio: m.index!, comPreposicao: false });
    }
    tirar(m, trecho);
  }
  for (const m of [...resto.matchAll(NORMA_E_DISPOSITIVO)]) {
    const [inteiro, norma, numero, ano, art, letra, par, parNome, blocoDoInciso, prefixo, inc] = m;
    if (!comMaiuscula(norma!)) continue;
    const comInciso = ehInciso(inc, prefixo);
    // O inciso que não é inciso fica fora do trecho: a citação termina no artigo.
    const trecho = texto.slice(m.index!, m.index! + inteiro.length - (blocoDoInciso && !comInciso ? blocoDoInciso.length : 0));
    saida.push({ tipo: "dispositivo", chave: chave(norma!, numero, ano, idDoDispositivo(art!, letra, par, parNome, comInciso ? inc : undefined)), trecho, inicio: m.index!, comPreposicao: false });
  }
  return saida;
}

/**
 * A base legal de um prazo escrita como a citação espera: "CPC, art. 1.003, § 5º" e
 * "art. 477, § 1º, CPC" viram "art. 1.003, § 5º do CPC", e "arts. 350 e 351" vira uma
 * citação para cada artigo. Vazio quando o texto não diz um artigo e uma lei.
 */
export function citacaoDaBaseLegal(texto: string): string {
  const limpo = texto.replace(/\s+/g, " ").trim();
  // Já no jeito da citação ("art. 5º, LV, da CF") fica como está; a norma antes ou só com a vírgula é reescrita.
  if (extrairCitacoes(limpo).some((c) => c.tipo !== "dispositivo") || dispositivos(limpo).some((c) => c.comPreposicao)) return limpo;
  const norma = NORMA_SOLTA.exec(limpo);
  if (!norma) return "";
  const resto = `${limpo.slice(0, norma.index)} ${limpo.slice(norma.index + norma[0].length)}`;
  const artigos = /\barts?\.?\s*(\d.*)/iu.exec(resto)?.[1];
  if (!artigos) return "";
  const de = /^(?:lei|clt|cf|crfb|lindb|constitui|consolida)/iu.test(norma[0]) ? "da" : "do";
  return artigos
    .split(/\s+e\s+/)
    .map((a) => `art. ${a.replace(/[\s,;.]+$/, "")} ${de} ${norma[0]}`)
    .join("; ");
}

export function extrairCitacoes(texto: string): Citacao[] {
  const saida: Citacao[] = [];
  for (const m of texto.matchAll(SUMULA)) {
    const vinculante = !!m[1];
    const trib = m[3] ? tribunal(m[3]) : vinculante ? "STF" : null;
    if (!trib) continue;
    const tipo = vinculante ? "sumula_vinculante" : "sumula";
    saida.push({ tipo, chave: `${tipo}:${trib}:${semPontos(m[2]!)}`, trecho: m[0], inicio: m.index! });
  }
  for (const m of texto.matchAll(TEMA)) {
    const trib = m[2] ? m[2].toUpperCase() : "STF";
    // O tema do TST é o do IRR: a chave é a que o radar guarda do BNP ("irr:TST:12").
    if (trib === "TST") saida.push({ tipo: "irr", chave: `irr:TST:${semPontos(m[1]!)}`, trecho: m[0], inicio: m.index! });
    else saida.push({ tipo: "tema", chave: `tema:${trib}:${semPontos(m[1]!)}`, trecho: m[0], inicio: m.index! });
  }
  saida.push(...dispositivos(texto).map(({ comPreposicao: _, ...c }) => c));
  for (const m of texto.matchAll(PRECEDENTE)) {
    const classe = m[1]!.replace(/\s+/g, " ");
    const chave = CONTROLE_CONCENTRADO.has(classe) ? `${classe.toLowerCase()}:STF:${semPontos(m[2]!)}` : `precedente:${classe}:${semPontos(m[2]!)}`;
    saida.push({ tipo: "precedente", chave, trecho: m[0], inicio: m.index! });
  }
  for (const m of texto.matchAll(CNJ)) {
    // Dígito verificador errado é número digitado errado: não há processo a conferir.
    const cnj = lerCnj(m[0]);
    if (cnj) saida.push({ tipo: "processo", chave: `processo:${cnj.digitos}`, trecho: m[0], inicio: m.index! });
  }
  for (const m of texto.matchAll(OJ)) {
    const orgao = m[2] ? `SBDI-${m[2]}` : tribunal(m[3]!);
    saida.push({ tipo: "oj", chave: `oj:${orgao}:${Number(m[1])}`, trecho: m[0], inicio: m.index! });
  }
  return saida.sort((a, b) => a.inicio - b.inicio);
}
