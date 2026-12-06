/**
 * Jurisprudência verificada: o acervo (temas do STJ, BNP e normas.leg.br) e a
 * conferência das citações de uma peça. Cada citação ganha um selo:
 *   verificada      existe na fonte oficial e está em vigor;
 *   com_ressalva    existe, mas cancelada, revogada, sem tese ou sem o texto do artigo;
 *   nao_verificada  fora do acervo ("confira antes de usar"), nunca "inexistente".
 *
 * Os temas do STJ chegam pela carga semanal; o BNP e as leis, sob demanda, e
 * ficam guardados. A demonstração nunca vai às fontes: confere só no acervo.
 */
import { createHash } from "node:crypto";
import { citacaoDaBaseLegal, extrairCitacoes, formatarDia, type Citacao } from "@decreta/core";
import { acervoDocumentos, acervoNormas, acervoNovidades, type Database, type DispositivoNoAcervo, type SeloDaCitacao, type VerificacaoDaPeca } from "@decreta/db";
import { acharDispositivo, baixarNorma, baixarTemasDoStj, buscarNoBnp, urnDaNorma, type NormaDoNormasLeg, type PrecedenteDoBnp } from "@decreta/tribunais";
import { eq, sql } from "drizzle-orm";
import { ehDemonstracao } from "./captura.ts";

type Log = (msg: string, extra?: Record<string, unknown>) => void;

export interface DepsDoAcervo {
  db: Database;
  fetch?: typeof fetch;
  log?: Log;
}

export type CitacaoVerificada = VerificacaoDaPeca["citacoes"][number];

const FONTES = { stj_dados_abertos: "STJ, Portal de Dados Abertos", cnj_bnp: "CNJ, Banco Nacional de Precedentes", normas_leg: "normas.leg.br (Congresso Nacional)" } as const;

/** A lei guardada vale por 30 dias; depois, a próxima conferência baixa de novo. */
const VALIDADE_DA_NORMA_MS = 30 * 24 * 60 * 60 * 1000;
/** O BNP é atualizado duas vezes por mês: o precedente guardado volta à fonte depois de 15 dias. */
const VALIDADE_DO_BNP_MS = 15 * 24 * 60 * 60 * 1000;

const CONFIRA = "Confira na fonte antes de usar.";

const hash = (...partes: (string | null)[]) => createHash("sha256").update(partes.map((p) => p ?? "").join("\n")).digest("hex");

/** Carga semanal: todos os temas repetitivos do STJ. Falhou, o acervo fica com a última versão. */
export async function sincronizarTemasDoStj(deps: DepsDoAcervo): Promise<{ temas: number }> {
  const { temas, atualizadoEm } = await baixarTemasDoStj({ fetch: deps.fetch });
  const linhas = temas.map((t) => ({
    chave: `tema:STJ:${t.numero}`,
    fonte: "stj_dados_abertos",
    situacao: t.situacao,
    cancelado: /^cancelad/i.test(t.situacao),
    texto: t.tese ?? t.questao,
    url: t.url,
    hash: hash(t.situacao, t.tese ?? t.questao),
    atualizadoNaFonte: atualizadoEm,
  }));
  for (let i = 0; i < linhas.length; i += 500) {
    await deps.db
      .insert(acervoDocumentos)
      .values(linhas.slice(i, i + 500))
      .onConflictDoUpdate({
        target: acervoDocumentos.chave,
        set: { situacao: sql`excluded.situacao`, cancelado: sql`excluded.cancelado`, texto: sql`excluded.texto`, url: sql`excluded.url`, hash: sql`excluded.hash`, atualizadoNaFonte: sql`excluded.atualizado_na_fonte`, capturadoEm: sql`now()` },
      });
  }
  return { temas: linhas.length };
}

/**
 * Guarda (ou atualiza) um precedente do BNP no acervo, pela chave da citação.
 * Situação que mudou desde a última vez é novidade para o radar, mesmo quando
 * quem a descobriu foi uma verificação de peça, e não a sincronização.
 */
export async function guardarPrecedente(db: Database, chave: string, p: PrecedenteDoBnp): Promise<{ novidade: boolean }> {
  const [antes] = await db.select({ situacao: acervoDocumentos.situacao }).from(acervoDocumentos).where(eq(acervoDocumentos.chave, chave));
  const valores = { chave, fonte: "cnj_bnp", situacao: p.situacao, cancelado: p.cancelado, texto: p.texto, questao: p.questao, url: p.url, hash: hash(p.situacao, p.texto), atualizadoNaFonte: p.atualizadoEm };
  await db
    .insert(acervoDocumentos)
    .values(valores)
    .onConflictDoUpdate({ target: acervoDocumentos.chave, set: { ...valores, capturadoEm: new Date() } });
  const novidade = !!antes && !!p.situacao && antes.situacao !== p.situacao;
  if (novidade) await db.insert(acervoNovidades).values({ chave, situacaoAntes: antes!.situacao, situacao: p.situacao });
  return { novidade };
}

async function guardarNorma(db: Database, sigla: string, n: NormaDoNormasLeg) {
  const dispositivos: Record<string, DispositivoNoAcervo> = {};
  for (const [id, d] of n.dispositivos) dispositivos[id] = { texto: d.texto, revogado: d.revogado, desde: d.desde, url: d.url };
  const valores = { sigla, urn: n.urn, nome: n.nome, apelido: n.apelido, url: n.url, porDispositivo: n.porDispositivo, dispositivos, atualizadoNaFonte: n.atualizadoEm };
  await db
    .insert(acervoNormas)
    .values(valores)
    .onConflictDoUpdate({ target: acervoNormas.sigla, set: { ...valores, capturadoEm: new Date() } });
}

/** As leis que a tabela de base legal cita (`baseLegalDaTabela`). */
const LEIS_DA_TABELA = ["CPC", "CLT", "LEI-9099-1995"];

/**
 * Guarda de antemão as leis da tabela: a demonstração não vai às fontes, e a primeira
 * pessoa a abrir um prazo não espera o download. Uma lei que falhar fica para a próxima carga.
 */
export async function guardarLeisDaTabela(deps: DepsDoAcervo): Promise<{ leis: number }> {
  let leis = 0;
  for (const sigla of LEIS_DA_TABELA) {
    try {
      const n = await baixarNorma(urnDaNorma(sigla)!, { fetch: deps.fetch });
      if (!n) continue;
      await guardarNorma(deps.db, sigla, n);
      leis++;
    } catch (e) {
      deps.log?.("acervo: o normas.leg.br não respondeu", { sigla, erro: String(e) });
    }
  }
  return { leis };
}

/** A espécie e o órgão no BNP para a citação; `null` se o BNP não tem (súmulas e OJs do TST). */
function noBnp(c: Citacao): { orgao: string; tipo: string; numero: number; rotulo: string } | null {
  const [tipo, tribunal, numero] = c.chave.split(":") as [string, string, string];
  // O BNP escreve o TRF com dois dígitos: "TRF04".
  const orgao = tribunal.replace(/^TRF(\d)$/, "TRF0$1");
  if (tipo === "sumula_vinculante") return { orgao, tipo: "SV", numero: Number(numero), rotulo: "Súmula Vinculante" };
  if (tipo === "sumula" && tribunal !== "TST") return { orgao, tipo: "SUM", numero: Number(numero), rotulo: "Súmula" };
  if (tipo === "tema" && tribunal === "STF") return { orgao, tipo: "RG", numero: Number(numero), rotulo: "Tema" };
  if (CONTROLE_CONCENTRADO.test(c.chave)) return { orgao, tipo: tipo.toUpperCase(), numero: Number(numero), rotulo: tipo.toUpperCase() };
  // As OJs do TST ("oj:SBDI-1:394") não estão no BNP; as dos tribunais regionais, sim.
  if (tipo === "oj" && !tribunal.startsWith("SBDI")) return { orgao, tipo: "OJ", numero: Number(numero), rotulo: "OJ" };
  return null;
}

/** ADI, ADC, ADO e ADPF do STF: "adi:STF:4277". */
const CONTROLE_CONCENTRADO = /^(adi|adc|ado|adpf):/;

/** Situações do tema do STJ sem tese firmada ou com tese mudada. */
const TEMA_SEM_TESE = /^(afetado|em julgamento|sem processo vinculado)/i;

export function seloDoDocumento(rotulo: string, d: Pick<typeof acervoDocumentos.$inferSelect, "chave" | "situacao" | "cancelado">): Pick<CitacaoVerificada, "selo" | "motivo"> {
  const base = `${rotulo}: ${d.situacao}.`;
  if (d.cancelado) return { selo: "com_ressalva", motivo: `${base} Não use como precedente sem conferir.` };
  // No controle concentrado, só a decisão de mérito é verificada: o BNP pode guardar só a cautelar ou um recurso.
  if (CONTROLE_CONCENTRADO.test(d.chave) && d.situacao !== "Decisão de mérito") return { selo: "com_ressalva", motivo: `${base} O BNP guarda esta decisão, não a de mérito; confira o andamento no STF.` };
  if (/^revisad/i.test(d.situacao)) return { selo: "com_ressalva", motivo: `${base} A tese mudou; confira a atual.` };
  if (TEMA_SEM_TESE.test(d.situacao)) return { selo: "com_ressalva", motivo: `${base} Ainda sem tese firmada.` };
  return { selo: "verificada", motivo: base };
}

export const fonteDo = (d: { fonte: string; url: string; capturadoEm: Date }) => ({ nome: FONTES[d.fonte as keyof typeof FONTES] ?? d.fonte, url: d.url, capturadoEm: d.capturadoEm.toISOString() });

interface Contexto extends DepsDoAcervo {
  /** A demonstração confere só no que já está guardado. */
  soAcervo: boolean;
  /** Quando foi o último pedido ao BNP: no máximo um por segundo. */
  ultimoNoBnp: number;
  /** Quantos pedidos às fontes esta verificação já fez: há um teto por peça. */
  pedidosExternos: number;
  /** A mesma lei citada várias vezes, inclusive uma que não existe, é consultada uma vez só. */
  normas: Map<string, typeof acervoNormas.$inferSelect | null | "fora">;
}

const INTERVALO_DO_BNP_MS = 1000;
/** Teto de pedidos às fontes por verificação: uma peça com centenas de citações não prende o servidor por horas. */
const TETO_DE_PEDIDOS_EXTERNOS = 30;
const MUITAS_FONTES = "Muitas citações para conferir nas fontes de uma vez; esta ficou sem conferência. Verifique de novo.";

async function esperarVezNoBnp(ctx: Contexto) {
  const falta = ctx.ultimoNoBnp + INTERVALO_DO_BNP_MS - Date.now();
  if (falta > 0) await new Promise((r) => setTimeout(r, falta));
  ctx.ultimoNoBnp = Date.now();
}

async function documento(ctx: Contexto, c: Citacao): Promise<Omit<CitacaoVerificada, "chave" | "trecho" | "inicio">> {
  const [tipo, tribunal, numero] = c.chave.split(":") as [string, string, string];
  const bnp = noBnp(c);
  const rotulo = bnp ? `${tribunal}, ${bnp.rotulo} ${numero}` : `${tribunal}, Tema ${numero}`;
  let [d] = await ctx.db.select().from(acervoDocumentos).where(eq(acervoDocumentos.chave, c.chave));
  const vencido = d?.fonte === "cnj_bnp" && Date.now() - d.capturadoEm.getTime() > VALIDADE_DO_BNP_MS;
  if ((!d || vencido) && bnp && !ctx.soAcervo) {
    if (ctx.pedidosExternos >= TETO_DE_PEDIDOS_EXTERNOS) {
      if (!d) return { selo: "nao_verificada", motivo: MUITAS_FONTES, texto: null, fonte: null };
    } else {
    ctx.pedidosExternos++;
    try {
      await esperarVezNoBnp(ctx);
      const p = await buscarNoBnp(bnp, { fetch: ctx.fetch });
      if (p) {
        await guardarPrecedente(ctx.db, c.chave, p);
        [d] = await ctx.db.select().from(acervoDocumentos).where(eq(acervoDocumentos.chave, c.chave));
      }
    } catch (e) {
      ctx.log?.("acervo: o BNP não respondeu", { chave: c.chave, erro: String(e) });
      // Sem a fonte, a versão guardada (mesmo vencida) ainda serve.
      if (!d) return { selo: "nao_verificada", motivo: "A fonte não respondeu agora. Confira antes de usar.", texto: null, fonte: null };
    }
    }
  }
  if (d) return { ...seloDoDocumento(rotulo, d), texto: d.texto, fonte: fonteDo(d) };
  const motivo = ctx.soAcervo
    ? `Não está no acervo guardado. ${CONFIRA}`
    : tipo === "tema" && tribunal === "STJ"
      ? `Não está entre os temas do STJ no acervo. ${CONFIRA}`
      : `Não está no Banco Nacional de Precedentes. ${CONFIRA}`;
  return { selo: "nao_verificada", motivo, texto: null, fonte: null };
}

async function norma(ctx: Contexto, sigla: string): Promise<typeof acervoNormas.$inferSelect | null | "fora"> {
  if (ctx.normas.has(sigla)) return ctx.normas.get(sigla)!;
  const n = await normaDaFonte(ctx, sigla);
  ctx.normas.set(sigla, n);
  return n;
}

async function normaDaFonte(ctx: Contexto, sigla: string): Promise<typeof acervoNormas.$inferSelect | null | "fora"> {
  const [guardada] = await ctx.db.select().from(acervoNormas).where(eq(acervoNormas.sigla, sigla));
  const fresca = guardada && Date.now() - guardada.capturadoEm.getTime() < VALIDADE_DA_NORMA_MS;
  if (fresca || ctx.soAcervo) return guardada ?? null;
  const urn = urnDaNorma(sigla);
  if (!urn) return guardada ?? null;
  if (ctx.pedidosExternos >= TETO_DE_PEDIDOS_EXTERNOS) return guardada ?? "fora";
  ctx.pedidosExternos++;
  try {
    const n = await baixarNorma(urn, { fetch: ctx.fetch });
    if (!n) return null;
    await guardarNorma(ctx.db, sigla, n);
    const [nova] = await ctx.db.select().from(acervoNormas).where(eq(acervoNormas.sigla, sigla));
    return nova ?? null;
  } catch (e) {
    ctx.log?.("acervo: o normas.leg.br não respondeu", { sigla, erro: String(e) });
    // Sem a fonte, a versão guardada (mesmo vencida) ainda serve.
    return guardada ?? "fora";
  }
}

async function dispositivo(ctx: Contexto, c: Citacao): Promise<Omit<CitacaoVerificada, "chave" | "trecho" | "inicio">> {
  const [, sigla, id] = c.chave.split(":") as [string, string, string];
  // Código revogado citado pelo ano antigo: o artigo não corresponde ao do código atual.
  if (sigla === "CPC-1973") return { selo: "com_ressalva", motivo: "Código de Processo Civil de 1973, revogado pelo CPC/2015: confira o artigo correspondente no código atual.", texto: null, fonte: null };
  if (sigla === "CC-1916") return { selo: "com_ressalva", motivo: "Código Civil de 1916, revogado pelo CC/2002: confira o artigo correspondente no código atual.", texto: null, fonte: null };
  const n = await norma(ctx, sigla);
  if (n === "fora") return { selo: "nao_verificada", motivo: "A fonte não respondeu agora. Confira antes de usar.", texto: null, fonte: null };
  if (!n) return { selo: "nao_verificada", motivo: ctx.soAcervo ? `Não está no acervo guardado. ${CONFIRA}` : `Não achei esta lei no normas.leg.br. ${CONFIRA}`, texto: null, fonte: null };
  const fonteDaNorma = { nome: FONTES.normas_leg, url: n.url, capturadoEm: n.capturadoEm.toISOString() };
  if (!n.porDispositivo) return { selo: "com_ressalva", motivo: "A lei existe, mas a fonte não traz o texto de cada artigo. Confira o artigo no Diário Oficial.", texto: null, fonte: fonteDaNorma };
  const nome = n.apelido ?? n.nome;
  const d = acharDispositivo({ dispositivos: new Map(Object.entries(n.dispositivos).map(([k, v]) => [k, { id: k, ...v }])) }, id);
  if (!d) return { selo: "nao_verificada", motivo: `Este dispositivo não aparece no texto compilado do ${nome}. ${CONFIRA}`, texto: null, fonte: fonteDaNorma };
  const fonte = { ...fonteDaNorma, url: d.url };
  if (d.revogado) return { selo: "com_ressalva", motivo: d.desde ? `Revogado em ${formatarDia(d.desde)}.` : "Revogado.", texto: d.texto, fonte };
  return { selo: "verificada", motivo: `Em vigor no texto compilado do ${nome}.`, texto: d.texto, fonte };
}

async function conferir(ctx: Contexto, c: Citacao): Promise<Omit<CitacaoVerificada, "chave" | "trecho" | "inicio">> {
  const tribunal = c.chave.split(":")[1];
  if ((c.tipo === "oj" && tribunal?.startsWith("SBDI")) || ((c.tipo === "sumula" || c.tipo === "tema") && tribunal === "TST")) {
    return { selo: "nao_verificada", motivo: `As súmulas e OJs do TST ainda não estão no acervo. ${CONFIRA}`, texto: null, fonte: null };
  }
  // O controle concentrado do STF ("adi:STF:4277") está no BNP; os outros acórdãos, não.
  if (c.tipo === "precedente" && !CONTROLE_CONCENTRADO.test(c.chave)) return { selo: "nao_verificada", motivo: `Acórdãos ainda não estão no acervo. ${CONFIRA}`, texto: null, fonte: null };
  if (c.tipo === "processo") return { selo: "nao_verificada", motivo: `Processos citados pelo número ainda não são conferidos. ${CONFIRA}`, texto: null, fonte: null };
  if (c.tipo === "dispositivo") return dispositivo(ctx, c);
  return documento(ctx, c);
}

/**
 * Todas as citações do texto, cada uma com o selo, o motivo e a fonte. Com
 * `soAcervo`, confere só no que já está guardado, sem ir às fontes (a resposta
 * do Perguntar não espera download).
 */
export async function verificarCitacoes(deps: DepsDoAcervo, organizationId: string, texto: string, opcoes: { soAcervo?: boolean } = {}): Promise<CitacaoVerificada[]> {
  const ctx: Contexto = { ...deps, soAcervo: opcoes.soAcervo || (await ehDemonstracao(deps.db, organizationId)), ultimoNoBnp: 0, pedidosExternos: 0, normas: new Map() };
  const saida: CitacaoVerificada[] = [];
  // Uma por vez: as fontes pedem calma, e a mesma lei citada duas vezes é baixada uma só.
  for (const c of extrairCitacoes(texto)) saida.push({ chave: c.chave, trecho: c.trecho, inicio: c.inicio, ...(await conferir(ctx, c)) });
  return saida;
}

/** O artigo da base legal está no acervo guardado: a marca de sugerido sai. Não vai às fontes, porque as fichas e as listas não esperam download. */
export async function artigoAchadoNoAcervo(deps: DepsDoAcervo, organizationId: string, fundamento: string): Promise<boolean> {
  const citacao = citacaoDaBaseLegal(fundamento);
  if (!citacao) return false;
  const lei = await verificarCitacoes(deps, organizationId, citacao, { soAcervo: true });
  return lei.length > 0 && lei.every((l) => l.selo === "verificada");
}

export function resumoDaVerificacao(citacoes: { selo: SeloDaCitacao }[]): VerificacaoDaPeca["resumo"] {
  const conta = (s: SeloDaCitacao) => citacoes.filter((c) => c.selo === s).length;
  return { verificadas: conta("verificada"), comRessalva: conta("com_ressalva"), naoVerificadas: conta("nao_verificada") };
}

export const hashDoTexto = (texto: string) => hash(texto);
