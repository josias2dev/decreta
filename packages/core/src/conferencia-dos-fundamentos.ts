/**
 * A auditoria assistida dos fundamentos da peça. A IA lista cada afirmação
 * jurídica (tese, regra de direito, efeito jurídico) e a chave que a sustenta;
 * quem confere é o código: a chave está entre o que a peça citou ou recuperou do
 * acervo, o trecho é literal no texto guardado, e o veredito da sustentação é do
 * segundo passo de IA. O que não tem fundamento sai marcado
 * [CONFERIR O FUNDAMENTO: ...] no texto. Se a lista está completa, o código não
 * tem como saber: por isso é auditoria assistida, não garantia.
 *
 * Aqui também ficam o estado "conferida", derivado das três conferências, e as
 * citações não verificadas que o advogado confirma antes de revisar.
 */
import { checarPeca, type CitacaoComSelo } from "./checagem-da-peca.ts";
import { extrairCitacoes } from "./citacoes.ts";
import { datasDe, valoresDe } from "./conferencia-dos-fatos.ts";

/** Um dispositivo de lei ou julgado do acervo que a peça citou ou recuperou: o que a IA pode apontar. */
export interface FonteDoFundamento {
  chave: string;
  /** Montado pelo servidor: "art. 14 do CDC", "Súmula 608 do STJ". */
  rotulo: string;
  /** O texto guardado no acervo. */
  texto: string;
}

/** O que a IA devolve para cada afirmação jurídica. */
export interface FundamentoListado {
  afirmacao: string;
  /** A afirmação em poucas palavras: vai na marca. */
  resumo: string;
  chave: string | null;
  trecho: string | null;
}

export type SituacaoDoFundamento = "fundamentado" | "com_ressalva" | "a_conferir" | "sem_veredito";

export interface FundamentoDaPeca {
  /** A frase, como está no texto da peça. */
  afirmacao: string;
  resumo: string;
  situacao: SituacaoDoFundamento;
  chave: string | null;
  rotulo: string | null;
  /** O trecho da fonte que a IA apontou; nulo quando não confere. */
  trecho: string | null;
  motivo: string | null;
}

/** O que o segundo passo de IA disse; nulo quando ele falhou. */
export type VereditoDaSustentacao = { veredito: "sim" | "parcial" | "nao"; justificativa: string } | null;

/** Um par que passou na chave e no trecho e vai ao segundo passo: o trecho sustenta a afirmação? */
export interface ParASustentar {
  id: string;
  chave: string;
  rotulo: string;
  trecho: string;
  afirmacao: string;
}

export interface ResultadoDosFundamentos {
  /** O texto com as marcas [CONFERIR O FUNDAMENTO: ...]. */
  texto: string;
  fundamentos: FundamentoDaPeca[];
  resumo: { fundamentados: number; comRessalva: number; aConferir: number; semVeredito: number };
}

interface EntradaDaAuditoria {
  texto: string;
  fontes: readonly FonteDoFundamento[];
  listados: readonly FundamentoListado[];
  /** `ehLiteral` da API: o mesmo critério do Perguntar. */
  ehLiteral: (texto: string, trecho: string) => boolean;
}

/* ------------------------------------------------------------------ */
/* Achar a afirmação no texto                                            */
/* ------------------------------------------------------------------ */

/** As marcas de revisão: ficam de fora na hora de achar a frase. */
const MARCAS = /\[(?:COMPLETAR|A COMPROVAR|JURISPRUD[ÊE]NCIA|CONFERIR A LEI|CONFERIR O FUNDAMENTO)[^\]\n]*\]/g;
const MARCA_DO_FUNDAMENTO = /\[CONFERIR O FUNDAMENTO\s*:?\s*([^\]\n]*)\]/g;
/** Menos que isso não é afirmação. */
const AFIRMACAO_MINIMA = 12;
const PONTAS = /^[\s"'“”‘’.,;:…]+|[\s"'“”‘’.,;:…]+$/g;
const FIM_DE_FRASE = /[.!?]+(?=\s+[\p{Lu}"“(\[]|\s*$)/u;
const RESUMO_MAXIMO = 80;

/** Caixa, acento, espaços e aspas iguais; as marcas e o negrito somem. Guarda a posição de cada letra no original. */
function normalizar(t: string): { texto: string; mapa: number[] } {
  const semMarcas = t.replace(MARCAS, (m) => " ".repeat(m.length));
  let texto = "";
  const mapa: number[] = [];
  for (let i = 0; i < semMarcas.length; i++) {
    const c = semMarcas[i]!;
    if (c === "*") continue;
    if (/\s/.test(c)) {
      if (texto && !texto.endsWith(" ")) {
        texto += " ";
        mapa.push(i);
      }
      continue;
    }
    texto += c === "“" || c === "”" ? '"' : c === "‘" || c === "’" ? "'" : /[‐‑‒–—]/.test(c) ? "-" : c.normalize("NFD")[0]!.toLowerCase();
    mapa.push(i);
  }
  return { texto, mapa };
}

function acharAfirmacao(n: { texto: string; mapa: number[] }, afirmacao: string): { inicio: number; fim: number; comPonto: boolean } | null {
  const a = normalizar(afirmacao).texto.replace(PONTAS, "");
  if (a.length < AFIRMACAO_MINIMA) return null;
  const i = n.texto.indexOf(a);
  if (i < 0) return null;
  const inicio = n.mapa[i]!;
  const fim = n.mapa[i + a.length - 1]! + 1;
  return { inicio, fim, comPonto: /[.!?;:]$/.test(afirmacao.trim()) };
}

/** O fim da frase em que a afirmação termina, sem passar da linha: é onde a marca entra. */
function fimDaFrase(texto: string, posicao: number): number {
  const quebra = texto.indexOf("\n", posicao);
  const linha = texto.slice(posicao, quebra < 0 ? texto.length : quebra);
  if (/[.!?]$/.test(texto.slice(0, posicao)) && !/^\s*\(/.test(linha)) return posicao;
  const m = FIM_DE_FRASE.exec(linha);
  return m ? posicao + m.index + m[0].length : posicao + linha.trimEnd().length;
}

/** Depois das marcas de outras conferências que já seguem a frase: a [A COMPROVAR] continua colada à frase dela. */
function depoisDasMarcas(texto: string, posicao: number): number {
  const m = /^(?:[^\S\n]*\[(?:COMPLETAR|A COMPROVAR|JURISPRUD[ÊE]NCIA|CONFERIR A LEI)[^\]\n]*\])*/.exec(texto.slice(posicao));
  return posicao + (m?.[0].length ?? 0);
}

/** O resumo vai dentro da marca: sem colchete, quebra, citação, data nem valor, que virariam pendência de outra conferência. */
function resumoDaMarca(resumo: string): string {
  let r = resumo.replace(/[[\]\r\n]/g, " ");
  for (const c of extrairCitacoes(r).reverse()) r = r.slice(0, c.inicio) + " ".repeat(c.trecho.length) + r.slice(c.inicio + c.trecho.length);
  for (const x of [...datasDe(r), ...valoresDe(r)]) r = r.replace(x.texto, " ".repeat(x.texto.length));
  r = r.replace(/\s+/g, " ").trim().replace(/[.;:]+$/, "");
  if (r.length > RESUMO_MAXIMO) r = r.slice(0, r.lastIndexOf(" ", RESUMO_MAXIMO) > 0 ? r.lastIndexOf(" ", RESUMO_MAXIMO) : RESUMO_MAXIMO);
  return r || "afirmação sem fonte";
}

/* ------------------------------------------------------------------ */
/* A auditoria                                                           */
/* ------------------------------------------------------------------ */

interface Checado {
  afirmacao: string;
  resumo: string;
  inicio: number;
  fim: number;
  fonte: FonteDoFundamento | null;
  chave: string | null;
  trecho: string | null;
  /** Nulo quando passou na chave e no trecho: o veredito decide. */
  problema: string | null;
}

const idDoPar = (chave: string, afirmacao: string) => `${chave}\u0000${afirmacao}`;

function checar(e: EntradaDaAuditoria): Checado[] {
  const n = normalizar(e.texto);
  const porChave = new Map(e.fontes.map((f) => [f.chave, f]));
  const saida: Checado[] = [];
  for (const l of e.listados) {
    const achada = acharAfirmacao(n, l.afirmacao);
    if (!achada || saida.some((s) => s.inicio === achada.inicio)) continue;
    // A pontuação final que a IA copiou faz parte da frase.
    const fim = achada.fim + (achada.comPonto && /[.!?;:]/.test(e.texto[achada.fim] ?? "") ? 1 : 0);
    const afirmacao = e.texto.slice(achada.inicio, fim);
    const base = { afirmacao, resumo: resumoDaMarca(l.resumo), inicio: achada.inicio, fim, chave: l.chave, trecho: l.trecho?.trim() || null };
    const fonte = l.chave ? porChave.get(l.chave) : undefined;
    if (!l.chave) saida.push({ ...base, fonte: null, problema: "Sem fonte na base do Decreta." });
    else if (!fonte) saida.push({ ...base, fonte: null, problema: "A IA apontou uma fonte que a peça não recuperou." });
    else if (!base.trecho || !e.ehLiteral(fonte.texto, base.trecho)) saida.push({ ...base, fonte, problema: `O trecho citado não está no texto de ${fonte.rotulo}.` });
    else saida.push({ ...base, fonte, problema: null });
  }
  return saida.sort((a, b) => a.inicio - b.inicio);
}

/** O que passou na chave e no trecho e vai ao segundo passo de IA. */
export function aSustentar(e: EntradaDaAuditoria): ParASustentar[] {
  return checar(e)
    .filter((c) => c.problema === null)
    .map((c) => ({ id: idDoPar(c.fonte!.chave, c.afirmacao), chave: c.fonte!.chave, rotulo: c.fonte!.rotulo, trecho: c.trecho!, afirmacao: c.afirmacao }));
}

/** A justificativa depois dos dois-pontos: minúscula no começo (menos sigla) e ponto no fim. */
const depoisDosDoisPontos = (s: string) => {
  const t = s.trim().replace(/^\p{Lu}(?=[\p{Ll}\s])/u, (c) => c.toLocaleLowerCase("pt-BR"));
  return /[.!?…]$/.test(t) ? t : `${t}.`;
};

/**
 * Fecha a auditoria: cada afirmação com a situação, e a marca logo depois da
 * frase do que não tem fundamento (sem chave válida, trecho que não confere ou
 * sustentação "não"). `vereditos` vem de `aSustentar`, pelo `id`; o que falta lá
 * fica sem veredito, sem marca, e a peça não fica conferida.
 */
export function conferirFundamentos(e: EntradaDaAuditoria & { vereditos: ReadonlyMap<string, VereditoDaSustentacao> }): ResultadoDosFundamentos {
  const marcas: { posicao: number; resumo: string }[] = [];
  const fundamentos: FundamentoDaPeca[] = checar(e).map((c) => {
    const base = { afirmacao: c.afirmacao, resumo: c.resumo, chave: c.chave, rotulo: c.fonte?.rotulo ?? null };
    const aConferir = (motivo: string): FundamentoDaPeca => {
      marcas.push({ posicao: depoisDasMarcas(e.texto, fimDaFrase(e.texto, c.fim)), resumo: c.resumo });
      return { ...base, situacao: "a_conferir", trecho: null, motivo };
    };
    if (c.problema) return aConferir(c.problema);
    const rotulo = c.fonte!.rotulo;
    const v = e.vereditos.get(idDoPar(c.fonte!.chave, c.afirmacao));
    if (!v) return { ...base, situacao: "sem_veredito", trecho: c.trecho, motivo: "Não deu para conferir agora se o trecho sustenta a afirmação." };
    if (v.veredito === "nao") return aConferir(`O trecho de ${rotulo} não sustenta a afirmação: ${depoisDosDoisPontos(v.justificativa)}`);
    if (v.veredito === "parcial") return { ...base, situacao: "com_ressalva", trecho: c.trecho, motivo: `O trecho de ${rotulo} sustenta a afirmação só em parte: ${depoisDosDoisPontos(v.justificativa)}` };
    return { ...base, situacao: "fundamentado", trecho: c.trecho, motivo: null };
  });

  // Do fim para o começo: uma marca não muda a posição das anteriores. A que já está ali (de outra rodada) fica.
  let texto = e.texto;
  const unicas = [...new Map(marcas.map((m) => [m.posicao, m])).values()].sort((a, b) => b.posicao - a.posicao);
  for (const m of unicas) {
    if (/^\s*\[CONFERIR O FUNDAMENTO/.test(texto.slice(m.posicao))) continue;
    texto = `${texto.slice(0, m.posicao)} [CONFERIR O FUNDAMENTO: ${m.resumo}]${texto.slice(m.posicao)}`;
  }
  const conta = (s: SituacaoDoFundamento) => fundamentos.filter((f) => f.situacao === s).length;
  return { texto, fundamentos, resumo: { fundamentados: conta("fundamentado"), comRessalva: conta("com_ressalva"), aConferir: conta("a_conferir"), semVeredito: conta("sem_veredito") } };
}

/** As marcas [CONFERIR O FUNDAMENTO: ...] do texto, com a posição. */
export function marcasDeFundamento(texto: string): { trecho: string; resumo: string; inicio: number; fim: number }[] {
  return [...texto.matchAll(MARCA_DO_FUNDAMENTO)].map((m) => ({ trecho: m[0], resumo: m[1]!.trim(), inicio: m.index!, fim: m.index! + m[0].length }));
}

/* ------------------------------------------------------------------ */
/* O estado "conferida"                                                  */
/* ------------------------------------------------------------------ */

/** Por que a IA não rodou: o mesmo de `ConferenciaDaPeca["semLigacao"]`. */
type SemLigacao = "cliente_sem_ia" | "ia_desligada" | "ia_falhou" | null;

const POR_QUE_NAO_RODOU: Record<Exclude<SemLigacao, null>, string> = {
  cliente_sem_ia: "o cliente recusou o uso de IA",
  ia_desligada: "a IA está desligada neste servidor",
  ia_falhou: "a IA falhou. Confira de novo",
};

const contagem = (n: number, um: string, varios: string) => (n === 1 ? `1 ${um}` : `${n} ${varios}`);

/**
 * A peça está conferida quando a verificação das citações, a conferência dos
 * fatos e a auditoria dos fundamentos valem para o texto atual, as duas da IA
 * rodaram de fato, e não há pendência delas no texto: artigo não verificado, lei
 * sem fonte, fato a comprovar e fundamento a conferir. Ninguém marca à mão.
 * `faltam` diz o que impede, em palavras.
 */
export function estadoDaConferencia(e: {
  texto: string;
  verificacao: { atual: boolean; citacoes: readonly CitacaoComSelo[] } | null;
  fatos: { atual: boolean; semLigacao: SemLigacao } | null;
  fundamentos: { atual: boolean; semLigacao: SemLigacao; fundamentos: readonly { situacao: SituacaoDoFundamento }[] } | null;
  demonstracao?: boolean;
}): { conferida: boolean; faltam: string[] } {
  const faltam: string[] = [];
  if (!e.verificacao?.atual) faltam.push("As citações não foram verificadas no texto atual.");
  if (!e.fatos?.atual) faltam.push("Os fatos não foram conferidos no texto atual.");
  else if (e.fatos.semLigacao) faltam.push(`A IA não ligou os fatos aos trechos: ${POR_QUE_NAO_RODOU[e.fatos.semLigacao]}.`);
  if (!e.fundamentos?.atual) faltam.push("A auditoria assistida dos fundamentos não rodou no texto atual.");
  else if (e.fundamentos.semLigacao) faltam.push(`A auditoria assistida dos fundamentos não rodou: ${POR_QUE_NAO_RODOU[e.fundamentos.semLigacao]}.`);
  else {
    const sem = e.fundamentos.fundamentos.filter((f) => f.situacao === "sem_veredito").length;
    if (sem) faltam.push(`${contagem(sem, "fundamento ficou", "fundamentos ficaram")} sem o veredito da IA. Confira de novo.`);
  }

  const pontos = checarPeca(e.texto, { citacoes: e.verificacao?.atual ? e.verificacao.citacoes : undefined, demonstracao: e.demonstracao });
  const tipo = (t: string) => pontos.filter((p) => p.tipo === t).length;
  const marcas = marcasDeFundamento(e.texto).length;
  if (marcas) faltam.push(`${contagem(marcas, "fundamento", "fundamentos")} a conferir.`);
  if (tipo("a_comprovar")) faltam.push(`${contagem(tipo("a_comprovar"), "fato", "fatos")} a comprovar.`);
  if (tipo("lei_sem_fonte")) faltam.push(`${contagem(tipo("lei_sem_fonte"), "lei", "leis")} a conferir.`);
  if (tipo("artigo_nao_verificado")) faltam.push(`${contagem(tipo("artigo_nao_verificado"), "artigo não verificado", "artigos não verificados")}.`);
  return { conferida: faltam.length === 0, faltam };
}

/* ------------------------------------------------------------------ */
/* As citações que o advogado confirma antes de revisar                  */
/* ------------------------------------------------------------------ */

/** Quem confirmou uma citação não verificada, e quando. Vale pela chave e pelo trecho, nunca pela posição. */
export interface ConfirmacaoDeCitacao {
  chave: string;
  trecho: string;
  por: string;
  em: string;
}

const mesmaCitacao = (a: { chave: string; trecho: string }, b: { chave: string; trecho: string }) => a.chave === b.chave && a.trecho.replace(/\s+/g, " ").trim() === b.trecho.replace(/\s+/g, " ").trim();

/**
 * Cada citação "não verificada" da verificação atual, uma vez só, com a
 * confirmação que vale para ela. Mudou o texto, a confirmação continua valendo
 * só para a citação que ficou igual.
 */
export function citacoesAConfirmar(
  citacoes: readonly (CitacaoComSelo & { trecho: string })[],
  confirmacoes: readonly ConfirmacaoDeCitacao[],
): { chave: string; trecho: string; motivo: string; confirmacao: ConfirmacaoDeCitacao | null }[] {
  const saida: { chave: string; trecho: string; motivo: string; confirmacao: ConfirmacaoDeCitacao | null }[] = [];
  for (const c of citacoes) {
    if (c.selo !== "nao_verificada" || saida.some((s) => mesmaCitacao(s, c))) continue;
    saida.push({ chave: c.chave, trecho: c.trecho, motivo: c.motivo, confirmacao: confirmacoes.find((x) => mesmaCitacao(x, c)) ?? null });
  }
  return saida;
}
