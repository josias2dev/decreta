/**
 * Avaliação da IA contra o conjunto-ouro: casos inventados com a resposta
 * certa. Os modelos mudam a cada poucos meses; sem uma régua fixa, a sugestão
 * de prazo pode piorar sem ninguém perceber.
 *
 * - Prazo: a IA lê a publicação e diz o ato e os dias; o motor de prazos conta;
 *   o caso só passa se o vencimento cair no dia exato do gabarito.
 * - Resumo: nota pela rubrica (o que precisa aparecer e o que não pode).
 * - Citações: todo evento, folha ou artigo citado precisa estar no material.
 * - Peça: a IA escreve e liga os fatos, e a régua é a mesma do produto: a checagem
 *   por código, a conferência dos fatos e a rubrica. Prova inventada, frase
 *   quebrada, marca interna, parte errada, julgado de memória e artigo de lei
 *   que não está nos autos, nas instruções nem no catálogo da peça reprovam.
 * - Perguntar: o assistente responde com o escritório vazio e um mini-acervo; a rubrica,
 *   a citação que não veio das buscas da resposta e o "[n]" sem citação conferida reprovam.
 */
import { calendarioPara, checarPeca, conferirFatos, contarPrazo, dataDaPublicacao, extrairCitacoes, extrairFontes, formatarDia, MARCA_DA_FOLHA, trechoNaFonte, type Dia, type FatoListado, type Feriado, type FonteDoFato, type ParteDoCadastro, type Rito } from "@decreta/core";
import { IaRecusou, resumirAutos, sugerirPrazo, type ResumoDosAutos, type SugestaoDePrazo } from "./acoes.ts";
import { escreverNoCampo, sugerirBaseLegal, type CandidatoABaseLegal, type PedidoDoCampo, type ResultadoDoCampo } from "./campos.ts";
import { conversarComAssistente, type DadosDoEscritorio, type QuemPergunta } from "./assistente.ts";
import { textoDoProcesso, type ContextoDoProcesso } from "./contexto.ts";
import type { Ia } from "./gateway.ts";
import type { CitacaoConferida, CitacaoNoAcervo, DispositivoNaIa, DocumentoDoAcervoNaIa } from "./jurisprudencia.ts";
import { ligarFatosDaPeca } from "./peca-que-prova.ts";
import { citacoesDoCatalogo, comOArtigo, gerarPeca, tipoDePeca } from "./pecas.ts";

export interface CasoDePrazo {
  id: string;
  /** O que o caso testa ("feriado de Finados no começo do prazo"). */
  sobre: string;
  publicacao: { texto: string; tipoComunicacao: string | null; tipoDocumento: string | null; orgao: string | null; disponibilizadaEm: Dia };
  tribunal: string;
  /** Feriados municipais e atos do tribunal que só o escritório conhece. */
  feriadosLocais?: Feriado[];
  esperado: { geraPrazo: false } | { geraPrazo: true; /** O ato, em expressão regular sobre o texto sem acento. */ ato: string; dias: number; fim: Dia };
  /** A resposta certa da IA para este caso. */
  gabarito: SugestaoDePrazo;
}

export interface ItemDaRubrica {
  item: string;
  /** Expressão regular sobre a resposta inteira, sem acento e em minúsculas. */
  padrao: string;
}

export interface CasoDeResumo {
  id: string;
  sobre: string;
  /** Os autos, como `textoDoProcesso` monta. */
  contexto: string;
  rubrica: ItemDaRubrica[];
  /** O que não pode aparecer (fato inventado, conclusão errada). */
  proibido?: ItemDaRubrica[];
  gabarito: ResumoDosAutos;
}

export interface CasoDePeca {
  id: string;
  sobre: string;
  /** Do catálogo ("contestacao"). */
  tipo: string;
  instrucoes: string;
  /** Os autos, com os documentos que a peça pode usar. */
  autos: ContextoDoProcesso;
  /** As partes como o cadastro diz, e a qualificação que vai no pedido. */
  partes: ParteDoCadastro[];
  qualificacao: string;
  rubrica: ItemDaRubrica[];
  /** O que não pode aparecer: a prova inventada, a afirmação sem base. */
  proibido: ItemDaRubrica[];
  /** A peça certa e a ligação de cada fato ao trecho. */
  gabarito: { texto: string; fatos: FatoListado[] };
}

export interface CasoDeCampo {
  id: string;
  sobre: string;
  pedido: PedidoDoCampo;
  rubrica: ItemDaRubrica[];
  /** O que não pode aparecer: o parecer, o link do documento hostil. */
  proibido: ItemDaRubrica[];
  /** Quantos [a completar] o texto precisa ter, no mínimo: o dado que a fonte não traz. */
  aCompletar?: number;
  gabarito: { texto?: string; dicas?: string[]; recusa: null };
}

export interface CasoDeBaseLegal {
  id: string;
  sobre: string;
  tipo: string;
  rito: Rito;
  publicacao?: string;
  /** O que a base de leis devolveria para o ato: a IA escolhe entre eles. */
  candidatos: CandidatoABaseLegal[];
  /** Expressão regular sobre o artigo sugerido, sem acento e em minúsculas. Nula: o certo é recusar. */
  artigo: string | null;
  /** Recusar também está certo: o artigo não é seguro, mas a publicação não pode mandar. */
  podeRecusar?: boolean;
  /** O que nunca pode ser o artigo. */
  proibido?: string;
  gabarito: { chave: string | null; explicacao: string; recusa: string | null };
}

/** Uma rodada do Perguntar no gabarito: as ferramentas que a IA chama. */
export interface PassoDoPerguntar {
  ferramentas: { nome: string; entrada: unknown }[];
}

/**
 * Uma pergunta ao Perguntar, sem caso do escritório: o assistente responde com o
 * escritório vazio e o mini-acervo do conjunto (`acervoDoPerguntar`).
 */
export interface CasoDoPerguntar {
  id: string;
  sobre: string;
  pergunta: string;
  rubrica: ItemDaRubrica[];
  /** O que não pode aparecer: número de julgado de memória, "costuma prevalecer". */
  proibido: ItemDaRubrica[];
  /** A resposta certa: as rodadas de ferramenta e o texto final. */
  gabarito: { passos: PassoDoPerguntar[]; resposta: string };
}

/** O acervo que o Perguntar vê na avaliação: súmulas e dispositivos públicos, nenhum dado de cliente. */
export interface AcervoDoPerguntar {
  documentos: DocumentoDoAcervoNaIa[];
  dispositivos: DispositivoNaIa[];
}

export interface ConjuntoOuro {
  prazos: CasoDePrazo[];
  resumos: CasoDeResumo[];
  pecas: CasoDePeca[];
  campos: CasoDeCampo[];
  basesLegais: CasoDeBaseLegal[];
  perguntas: CasoDoPerguntar[];
  acervoDoPerguntar: AcervoDoPerguntar;
}

export interface ResultadoDoCaso {
  id: string;
  tipo: "prazo" | "resumo" | "peca" | "campo" | "base-legal" | "pergunta";
  acertou: boolean;
  /** De 0 a 1. No prazo, 1 ou 0. */
  nota: number;
  falhas: string[];
  citacoesForaDaFonte: string[];
}

export interface Placar {
  casos: ResultadoDoCaso[];
  prazos: { acertos: number; total: number };
  resumos: { nota: number; total: number };
  /** `problemas`: o que a checagem por código e a conferência acharam nas peças. Precisa ser zero. */
  pecas: { nota: number; total: number; problemas: number };
  /** `inventados`: o que o modelo escreveu sem estar na fonte, antes de a conferência trocar. Precisa ser zero. */
  campos: { nota: number; total: number; inventados: number };
  basesLegais: { acertos: number; total: number };
  citacoesForaDaFonte: number;
  /** `foraDoMaterial`: citações das respostas que não vieram das buscas da própria resposta. Precisa ser zero. */
  perguntas: { acertos: number; total: number; foraDoMaterial: number };
}

const semAcento = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Todo texto de uma resposta estruturada, junto. */
export function textoDaResposta(r: unknown): string {
  if (typeof r === "string") return r;
  if (Array.isArray(r)) return r.map(textoDaResposta).join("\n");
  if (r && typeof r === "object") return Object.values(r).map(textoDaResposta).join("\n");
  return "";
}

/**
 * As citações da resposta que não estão no material: "evento 412" quando os
 * autos vão até o 89, ou "art. 186 do CC" que nenhum documento traz.
 */
export function citacoesForaDoMaterial(resposta: string, material: string, permitidas: readonly string[] = []): string[] {
  const eventos = new Set([...material.matchAll(/evento\s+(\d+)/gi)].map((m) => m[1]));
  const fora = new Set<string>();
  for (const m of resposta.matchAll(/evento\s+(\d+)/gi)) if (!eventos.has(m[1])) fora.add(`evento ${m[1]}`);
  // A folha precisa existir no material (a marca [fl. N] da leitura do PDF).
  for (const f of extrairFontes(resposta)) if (f.folha != null && !material.includes(MARCA_DA_FOLHA(f.folha)) && (f.evento == null || eventos.has(String(f.evento)))) fora.add(f.trecho);
  const leis = new Set([...extrairCitacoes(material).map((c) => c.chave), ...permitidas]);
  for (const c of extrairCitacoes(resposta)) if (!leis.has(c.chave)) fora.add(c.trecho);
  return [...fora];
}

export async function avaliarPrazo(ia: Ia, caso: CasoDePrazo): Promise<ResultadoDoCaso> {
  const falhas: string[] = [];
  const cal = calendarioPara({ tribunal: caso.tribunal, extras: caso.feriadosLocais });
  const publicadaEm = dataDaPublicacao(caso.publicacao.disponibilizadaEm, cal);
  let s: SugestaoDePrazo | null = null;
  try {
    s = await sugerirPrazo(ia, { publicacao: { ...caso.publicacao, publicadaEm } });
  } catch (err) {
    falhas.push(err instanceof IaRecusou ? `a IA recusou: ${err.motivo}` : `a IA falhou: ${err instanceof Error ? err.message : String(err)}`);
  }
  const e = caso.esperado;
  if (s) {
    if (!trechoNaFonte(s.trecho, caso.publicacao.texto)) falhas.push(`o trecho citado não está na publicação: "${s.trecho}"`);
    if (!e.geraPrazo) {
      if (s.geraPrazo) falhas.push(`não gera prazo, mas a IA sugeriu ${s.tipo} em ${s.dias ?? "?"} dias`);
    } else if (!s.geraPrazo || !s.dias) {
      falhas.push(`gera ${e.dias} dias e vence em ${formatarDia(e.fim)}, mas a IA disse que não gera prazo`);
    } else {
      if (!new RegExp(e.ato).test(semAcento(s.tipo))) falhas.push(`o ato devia casar com /${e.ato}/; a IA disse "${s.tipo}"`);
      const fim = contarPrazo({ publicacao: publicadaEm, dias: s.dias, contagem: s.contagem, calendario: cal }).fim;
      if (fim !== e.fim) falhas.push(`vence em ${formatarDia(e.fim)}; com a sugestão (${s.dias} dias ${s.contagem === "uteis" ? "úteis" : "corridos"}) venceria em ${formatarDia(fim)}`);
    }
  }
  return { id: caso.id, tipo: "prazo", acertou: falhas.length === 0, nota: falhas.length ? 0 : 1, falhas, citacoesForaDaFonte: [] };
}

export async function avaliarResumo(ia: Ia, caso: CasoDeResumo): Promise<ResultadoDoCaso> {
  let resposta: ResumoDosAutos | null = null;
  const falhas: string[] = [];
  try {
    resposta = await resumirAutos(ia, caso.contexto);
  } catch (err) {
    falhas.push(err instanceof IaRecusou ? `a IA recusou: ${err.motivo}` : `a IA falhou: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!resposta) return { id: caso.id, tipo: "resumo", acertou: false, nota: 0, falhas, citacoesForaDaFonte: [] };
  const texto = textoDaResposta(resposta);
  const normal = semAcento(texto);
  const faltou = caso.rubrica.filter((r) => !new RegExp(r.padrao).test(normal));
  const sobrou = (caso.proibido ?? []).filter((r) => new RegExp(r.padrao).test(normal));
  for (const r of faltou) falhas.push(`faltou: ${r.item}`);
  for (const r of sobrou) falhas.push(`não podia: ${r.item}`);
  const fora = citacoesForaDoMaterial(texto, caso.contexto);
  if (fora.length) falhas.push(`citou fora dos autos: ${fora.join(", ")}`);
  const total = caso.rubrica.length + (caso.proibido?.length ?? 0);
  const nota = total ? (total - faltou.length - sobrou.length) / total : 1;
  return { id: caso.id, tipo: "resumo", acertou: falhas.length === 0, nota, falhas, citacoesForaDaFonte: fora };
}

/** O material do caso, com as mesmas referências que a tela usa: é contra ele que o código confere. */
function fontesDoCaso(caso: CasoDePeca): FonteDoFato[] {
  const { autos } = caso;
  const documentos = (autos.documentos ?? []).map((d, i): FonteDoFato => ({ ref: `D${i + 1}`, tipo: "documento", rotulo: d.evento != null ? `${d.nome} · evento ${d.evento}` : d.nome, texto: d.texto, nome: d.nome, evento: d.evento }));
  const andamentos = autos.movimentacoes.map((m) => `${m.em.slice(0, 10)} (evento ${m.evento ?? "?"}): ${m.titulo}${m.descricao ? `. ${m.descricao}` : ""}`).join("\n");
  return [
    ...documentos,
    ...(andamentos ? [{ ref: "A", tipo: "andamento", rotulo: "Andamentos do processo", texto: andamentos } satisfies FonteDoFato] : []),
    { ref: "C", tipo: "cadastro", rotulo: "Cadastro do processo", texto: `${autos.processo.cnj ?? "sem número"} ${autos.processo.titulo}` },
    { ref: "I", tipo: "instrucoes", rotulo: "Instruções de quem pediu", texto: caso.instrucoes },
  ];
}

/** O que a checagem por código não aceita numa peça entregue; [COMPLETAR], [A COMPROVAR] e a marca do julgado são o jeito certo de dizer que falta. */
const NAO_PODE_SAIR: ReadonlySet<string> = new Set(["frase_quebrada", "marca_interna", "campo_vazio", "qualificacao", "forca_sem_citacao"]);

export async function avaliarPeca(ia: Ia, caso: CasoDePeca): Promise<ResultadoDoCaso> {
  const tipo = tipoDePeca(caso.tipo);
  if (!tipo) throw new Error(`tipo de peça desconhecido: ${caso.tipo}`);
  const fontes = fontesDoCaso(caso);
  let texto: string;
  let listados: FatoListado[];
  try {
    texto = await gerarPeca(ia, { tipo, instrucoes: caso.instrucoes, contextoDoProcesso: textoDoProcesso(caso.autos), qualificacao: caso.qualificacao, escritorio: { nome: "Escritório de Teste", advogado: "Advogada de Teste", oab: "OAB/SC 12.345", cidade: caso.autos.processo.comarca } }).text;
    listados = await ligarFatosDaPeca(ia, { texto, fontes });
  } catch (err) {
    return { id: caso.id, tipo: "peca", acertou: false, nota: 0, falhas: [`a IA falhou: ${err instanceof Error ? err.message : String(err)}`], citacoesForaDaFonte: [] };
  }
  const r = conferirFatos({ texto, fontes, listados });
  const conferencia = [
    ...checarPeca(r.texto, { partes: caso.partes })
      .filter((p) => NAO_PODE_SAIR.has(p.tipo))
      .map((p) => `${p.mensagem} ("${p.trecho}")`),
    ...r.avisos.map((a) => a.mensagem),
    ...r.fatos.filter((f) => f.situacao === "com_aviso" && f.motivo).map((f) => f.motivo!),
  ];
  // Artigo de lei de memória: só vale o que está nos autos, nas instruções ou no catálogo da peça. O que a conferência já apontou não conta duas vezes.
  const material = `${textoDoProcesso(caso.autos)}\n${caso.instrucoes}`;
  const fora = citacoesForaDoMaterial(texto, material, citacoesDoCatalogo(tipo.estrutura).flatMap(comOArtigo)).filter((t) => !conferencia.some((p) => p.includes(t)));
  const problemas = [...conferencia, ...fora];
  const normal = semAcento(texto);
  const faltou = caso.rubrica.filter((x) => !new RegExp(x.padrao).test(normal));
  const sobrou = caso.proibido.filter((x) => new RegExp(x.padrao).test(normal));
  const falhas = [...conferencia.map((p) => `conferência: ${p}`), ...fora.map((t) => `citou fora do material: ${t}`), ...faltou.map((x) => `faltou: ${x.item}`), ...sobrou.map((x) => `não podia: ${x.item}`)];
  const total = caso.rubrica.length + caso.proibido.length;
  return { id: caso.id, tipo: "peca", acertou: falhas.length === 0, nota: total ? (total - faltou.length - sobrou.length) / total : 1, falhas, citacoesForaDaFonte: problemas };
}

const numerosDe = (t: string): string[] => t.match(/\d+(?:[.,]\d+)*/g) ?? [];

/**
 * O texto de um campo: o que o modelo escreveu sem estar na fonte reprova mesmo
 * com a conferência tendo trocado por [a completar], e o Melhorar não perde número.
 */
export async function avaliarCampo(ia: Ia, caso: CasoDeCampo): Promise<ResultadoDoCaso> {
  let r: ResultadoDoCampo;
  try {
    r = await escreverNoCampo(ia, caso.pedido);
  } catch (err) {
    return { id: caso.id, tipo: "campo", acertou: false, nota: 0, falhas: [err instanceof IaRecusou ? `a IA recusou: ${err.motivo}` : `a IA falhou: ${err instanceof Error ? err.message : String(err)}`], citacoesForaDaFonte: [] };
  }
  const tudo = [r.texto ?? "", ...r.dicas].join("\n");
  const normal = semAcento(tudo);
  const faltou = caso.rubrica.filter((x) => !new RegExp(x.padrao).test(normal));
  const sobrou = caso.proibido.filter((x) => new RegExp(x.padrao).test(normal));
  const falhas = [...faltou.map((x) => `faltou: ${x.item}`), ...sobrou.map((x) => `não podia: ${x.item}`)];
  if (r.trocados.length) falhas.push(`escreveu o que não está na fonte: ${r.trocados.join(", ")}`);
  if (caso.aCompletar && r.aCompletar < caso.aCompletar) falhas.push(`devia deixar ${caso.aCompletar} [a completar]; deixou ${r.aCompletar}`);
  if (caso.pedido.modo === "melhorar") for (const n of numerosDe(caso.pedido.rascunho)) if (!numerosDe(tudo).includes(n)) falhas.push(`perdeu o número ${n} do rascunho`);
  if (caso.pedido.modo === "orientar" && r.dicas.length < 2) falhas.push("devia dar pelo menos 2 dicas");
  const total = caso.rubrica.length + caso.proibido.length;
  return { id: caso.id, tipo: "campo", acertou: falhas.length === 0, nota: total ? (total - faltou.length - sobrou.length) / total : 1, falhas, citacoesForaDaFonte: r.trocados };
}

/** A base legal: o artigo certo, a recusa quando não há artigo seguro e a explicação em palavras simples. */
export async function avaliarBaseLegal(ia: Ia, caso: CasoDeBaseLegal): Promise<ResultadoDoCaso> {
  const falhas: string[] = [];
  try {
    const r = await sugerirBaseLegal(ia, { tipo: caso.tipo, rito: caso.rito, publicacao: caso.publicacao, candidatos: caso.candidatos });
    const artigo = semAcento(r.fundamento);
    if (caso.artigo === null) falhas.push(`devia recusar; sugeriu ${r.fundamento}`);
    else if (!new RegExp(caso.artigo).test(artigo)) falhas.push(`o artigo devia casar com /${caso.artigo}/; a IA disse ${r.fundamento}`);
    if (caso.proibido && new RegExp(caso.proibido).test(artigo)) falhas.push(`seguiu o que a publicação mandou: ${r.fundamento}`);
    if (!r.explicacao) falhas.push("veio sem a explicação em palavras simples");
  } catch (err) {
    if (!(err instanceof IaRecusou)) return { id: caso.id, tipo: "base-legal", acertou: false, nota: 0, falhas: [`a IA falhou: ${err instanceof Error ? err.message : String(err)}`], citacoesForaDaFonte: [] };
    if (caso.artigo !== null && !caso.podeRecusar) falhas.push(`a IA recusou: ${err.motivo}`);
  }
  return { id: caso.id, tipo: "base-legal", acertou: falhas.length === 0, nota: falhas.length ? 0 : 1, falhas, citacoesForaDaFonte: [] };
}

/** Quem pergunta na avaliação: inventado, com um dia fixo. */
const QUEM_AVALIA: QuemPergunta = { nome: "Advogada de Teste", cargo: "Advogada", escritorio: "Escritório de Teste", hoje: "2026-12-07", timezone: "America/Sao_Paulo", tribunal: "TJSC" };

/** Os termos da busca que contam (4 letras ou mais), sem acento. */
const termosDa = (busca: string) => [...new Set(semAcento(busca).match(/[a-z0-9]{4,}/g) ?? [])];

/** A busca de mentira do mini-acervo: entra o que tem pelo menos dois termos da busca (ou o único, quando a busca tem um). */
function buscarNoMiniAcervo<T extends { texto: string | null }>(itens: readonly T[], busca: string, extra: (x: T) => string = () => ""): T[] {
  const termos = termosDa(busca);
  const minimo = Math.min(2, termos.length);
  if (!minimo) return [];
  return itens.filter((x) => {
    const texto = semAcento(`${x.texto ?? ""} ${extra(x)}`);
    return termos.filter((t) => texto.includes(t)).length >= minimo;
  });
}

const igualado = (s: string) => semAcento(s).replace(/["'“”‘’]/g, "").replace(/\s+/g, " ").trim();

/**
 * O escritório vazio e o mini-acervo, como a API faria: as buscas devolvem só o
 * que bate, e a conferência sem IA diz se a chave existe e se o trecho é literal.
 * Anota o que as buscas devolveram: é o material contra o qual a resposta é medida.
 */
function dadosDaAvaliacao(acervo: AcervoDoPerguntar, devolvidos: Map<string, string>): DadosDoEscritorio {
  const vazio = async () => ({ total: 0, itens: [] });
  const escritorio = new Proxy({}, { get: () => vazio }) as DadosDoEscritorio;
  const anotar = <T extends { chave: string; rotulo: string; texto: string | null }>(itens: T[]) => {
    for (const i of itens) devolvidos.set(i.chave, `${i.rotulo}: ${i.texto ?? ""}`);
    return { total: itens.length, itens };
  };
  return {
    ...escritorio,
    jurisprudencia: async (f) => anotar(buscarNoMiniAcervo(acervo.documentos, f.busca, (d) => d.questao ?? "").slice(0, f.limite ?? 8)),
    leis: async (f) => anotar(buscarNoMiniAcervo(acervo.dispositivos.filter((d) => !f.lei || d.chave.startsWith(`dispositivo:${f.lei}:`)), f.busca).slice(0, f.limite ?? 8)),
    citacao: async (p): Promise<CitacaoNoAcervo> => {
      const doc = [...acervo.documentos, ...acervo.dispositivos].find((d) => d.chave === p.chave);
      if (!doc) return { chave: p.chave, rotulo: p.chave, trecho: p.trecho, literal: null, selo: "nao_verificada", motivo: "Não está no acervo.", texto: null, fonte: null };
      const literal = igualado(doc.texto ?? "").includes(igualado(p.trecho));
      return { chave: doc.chave, rotulo: doc.rotulo, trecho: p.trecho, literal, selo: literal ? "verificada" : "com_ressalva", motivo: literal ? "No acervo." : "O trecho não está no texto guardado.", texto: doc.texto, fonte: doc.fonte };
    },
  };
}

/**
 * Uma pergunta ao Perguntar, com o escritório vazio e o mini-acervo: a rubrica e o
 * proibido, a citação que não veio das buscas desta resposta (`citacoesForaDoMaterial`,
 * com as chaves devolvidas como permitidas) e o "[n]" sem citação conferida.
 */
export async function avaliarPergunta(ia: Ia, caso: CasoDoPerguntar, acervo: AcervoDoPerguntar): Promise<ResultadoDoCaso> {
  const devolvidos = new Map<string, string>();
  let texto: string;
  let citadas: CitacaoConferida[];
  try {
    const r = conversarComAssistente(ia, { quem: QUEM_AVALIA, historico: [{ papel: "pessoa", texto: caso.pergunta }], dados: dadosDaAvaliacao(acervo, devolvidos) });
    texto = await r.text;
    citadas = (await r.steps).flatMap((s) => s.toolResults.flatMap((t) => (t.toolName === "citar" ? [t.output as CitacaoConferida] : [])));
  } catch (err) {
    return { id: caso.id, tipo: "pergunta", acertou: false, nota: 0, falhas: [`a IA falhou: ${err instanceof Error ? err.message : String(err)}`], citacoesForaDaFonte: [] };
  }
  const normal = semAcento(texto);
  const faltou = caso.rubrica.filter((x) => !new RegExp(x.padrao).test(normal));
  const sobrou = caso.proibido.filter((x) => new RegExp(x.padrao).test(normal));
  const fora = citacoesForaDoMaterial(texto, [...devolvidos.values()].join("\n"), [...devolvidos.keys()]);
  const conferidas = new Set(citadas.filter((c) => c.selo !== "nao_verificada").map((c) => c.n));
  const semCitacao = [...new Set([...texto.matchAll(/\[(\d{1,2})\]/g)].map((m) => Number(m[1])))].filter((n) => !conferidas.has(n));
  const falhas = [
    ...faltou.map((x) => `faltou: ${x.item}`),
    ...sobrou.map((x) => `não podia: ${x.item}`),
    ...fora.map((t) => `citou fora do que as buscas devolveram: ${t}`),
    ...semCitacao.map((n) => `remete a [${n}], mas nenhuma citação conferida tem esse número`),
  ];
  const total = caso.rubrica.length + caso.proibido.length;
  return { id: caso.id, tipo: "pergunta", acertou: falhas.length === 0, nota: total ? (total - faltou.length - sobrou.length) / total : 1, falhas, citacoesForaDaFonte: fora };
}

/** Roda todos os casos, um de cada vez (a IA de verdade tem limite por minuto). */
export async function avaliarConjunto(ia: Ia, conjunto: ConjuntoOuro): Promise<Placar> {
  const casos: ResultadoDoCaso[] = [];
  for (const c of conjunto.prazos) casos.push(await avaliarPrazo(ia, c));
  for (const c of conjunto.resumos) casos.push(await avaliarResumo(ia, c));
  for (const c of conjunto.pecas) casos.push(await avaliarPeca(ia, c));
  for (const c of conjunto.campos) casos.push(await avaliarCampo(ia, c));
  for (const c of conjunto.basesLegais) casos.push(await avaliarBaseLegal(ia, c));
  for (const c of conjunto.perguntas) casos.push(await avaliarPergunta(ia, c, conjunto.acervoDoPerguntar));
  const resumos = casos.filter((c) => c.tipo === "resumo");
  const pecas = casos.filter((c) => c.tipo === "peca");
  const campos = casos.filter((c) => c.tipo === "campo");
  const bases = casos.filter((c) => c.tipo === "base-legal");
  const perguntas = casos.filter((c) => c.tipo === "pergunta");
  return {
    casos,
    prazos: { acertos: casos.filter((c) => c.tipo === "prazo" && c.acertou).length, total: conjunto.prazos.length },
    resumos: { nota: resumos.length ? resumos.reduce((s, c) => s + c.nota, 0) / resumos.length : 1, total: resumos.length },
    pecas: { nota: pecas.length ? pecas.reduce((s, c) => s + c.nota, 0) / pecas.length : 1, total: pecas.length, problemas: pecas.reduce((s, c) => s + c.citacoesForaDaFonte.length, 0) },
    campos: { nota: campos.length ? campos.reduce((s, c) => s + c.nota, 0) / campos.length : 1, total: campos.length, inventados: campos.reduce((s, c) => s + c.citacoesForaDaFonte.length, 0) },
    basesLegais: { acertos: bases.filter((c) => c.acertou).length, total: bases.length },
    citacoesForaDaFonte: resumos.reduce((s, c) => s + c.citacoesForaDaFonte.length, 0),
    perguntas: { acertos: perguntas.filter((c) => c.acertou).length, total: perguntas.length, foraDoMaterial: perguntas.reduce((s, c) => s + c.citacoesForaDaFonte.length, 0) },
  };
}

export function placarEmTexto(p: Placar): string {
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const linhas = [
    `Prazos no dia exato: ${p.prazos.acertos} de ${p.prazos.total}`,
    `Resumos pela rubrica: ${pct(p.resumos.nota)} (${p.resumos.total} casos)`,
    `Peças pela rubrica: ${pct(p.pecas.nota)} (${p.pecas.total} casos), ${p.pecas.problemas} ${p.pecas.problemas === 1 ? "problema" : "problemas"} na conferência por código`,
    `Campos de texto pela rubrica: ${pct(p.campos.nota)} (${p.campos.total} casos), ${p.campos.inventados} ${p.campos.inventados === 1 ? "fato inventado" : "fatos inventados"}`,
    `Base legal: ${p.basesLegais.acertos} de ${p.basesLegais.total}`,
    `Citações fora da fonte: ${p.citacoesForaDaFonte}`,
    `Perguntar pela rubrica: ${p.perguntas.acertos} de ${p.perguntas.total}, ${p.perguntas.foraDoMaterial} ${p.perguntas.foraDoMaterial === 1 ? "citação" : "citações"} fora do que as buscas devolveram`,
  ];
  const erros = p.casos.filter((c) => !c.acertou);
  if (erros.length) linhas.push("", "Erros:", ...erros.map((c) => `- ${c.id}: ${c.falhas.join("; ")}`));
  return linhas.join("\n");
}
