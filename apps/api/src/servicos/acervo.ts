/**
 * Jurisprudência verificada: o acervo (temas do STJ, BNP e normas.leg.br) e a
 * conferência das citações de uma peça. Cada citação ganha um selo:
 *   verificada      existe na fonte oficial e está em vigor;
 *   com_ressalva    existe, mas cancelada, revogada, sem tese, sem o texto do artigo
 *                   ou com a redação mudada há menos de 12 meses;
 *   nao_verificada  fora do acervo ("confira antes de usar"), nunca "inexistente".
 *
 * Os temas do STJ chegam pela carga semanal; o BNP e as leis, sob demanda, e
 * ficam guardados. A demonstração nunca vai às fontes: confere só no acervo.
 */
import { createHash } from "node:crypto";
import { citacaoDaBaseLegal, extrairCitacoes, formatarDia, hojeEm, somarDias, somarMeses, type Citacao } from "@decreta/core";
import { acervoDispositivos, acervoDocumentos, acervoNormas, acervoNovidades, type Database, type DispositivoNoAcervo, type SeloDaCitacao, type VerificacaoDaPeca } from "@decreta/db";
import {
  acharDispositivo,
  baixarNorma,
  baixarTemasDoStj,
  baixarTextoCompilado,
  buscarNoBnp,
  separarArtigos,
  urnDaNorma,
  type NormaDoNormasLeg,
  type PrecedenteDoBnp,
  type VersaoDoDispositivo,
} from "@decreta/tribunais";
import { and, desc, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { ehDemonstracao } from "./captura.ts";
import { dispositivoPelaChave } from "./leis.ts";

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

/**
 * As leis guardadas de antemão, dispositivo por dispositivo: as da tabela de base legal
 * (`baseLegalDaTabela`) e os códigos mais citados. `artigos` é o último artigo que o
 * texto compilado tinha na conferência de 06/12/2026: separação com menos que isso é
 * texto cortado. CF, CPC e CC vêm por dispositivo e não passam pela separação.
 */
const LEIS_DA_TABELA: { sigla: string; artigos: number }[] = [
  { sigla: "CF", artigos: 250 },
  { sigla: "CPC", artigos: 1072 },
  { sigla: "CC", artigos: 2046 },
  { sigla: "CDC", artigos: 119 },
  { sigla: "CLT", artigos: 922 },
  { sigla: "CP", artigos: 361 },
  { sigla: "CPP", artigos: 811 },
  { sigla: "CTN", artigos: 218 },
  { sigla: "LINDB", artigos: 30 },
  { sigla: "LEI-9099-1995", artigos: 97 },
  { sigla: "LEI-8213-1991", artigos: 156 },
];

export const SIGLAS_DA_TABELA = LEIS_DA_TABELA.map((l) => l.sigla);

/**
 * Guarda de antemão as leis da tabela: a demonstração não vai às fontes, e a primeira
 * pessoa a abrir um prazo não espera o download. Uma lei que falhar fica para a próxima carga.
 */
export async function guardarLeisDaTabela(deps: DepsDoAcervo): Promise<{ leis: number }> {
  let leis = 0;
  for (const sigla of SIGLAS_DA_TABELA) if (await guardarLeiDaTabela(deps, sigla)) leis++;
  return { leis };
}

/**
 * Uma lei da tabela: os dados da norma (`acervo_normas`) e cada versão de cada
 * dispositivo (`acervo_dispositivos`). Sem texto por dispositivo, os artigos saem
 * do texto compilado, que só tem a redação atual. Separação que não fecha a
 * contagem de artigos deixa a lei fora da tabela de dispositivos (com o que já
 * estava guardado), e o motivo vai para o log. `false` se a lei não foi guardada.
 */
export async function guardarLeiDaTabela(deps: DepsDoAcervo, sigla: string): Promise<boolean> {
  const lei = LEIS_DA_TABELA.find((l) => l.sigla === sigla);
  if (!lei) return false;
  let n: NormaDoNormasLeg | null;
  try {
    n = await baixarNorma(urnDaNorma(sigla)!, { fetch: deps.fetch });
  } catch (e) {
    deps.log?.("acervo: o normas.leg.br não respondeu", { sigla, erro: String(e) });
    return false;
  }
  if (!n) return false;
  await guardarNorma(deps.db, sigla, n);
  if (n.versoes.length) {
    await guardarDispositivos(deps.db, sigla, n.urn, n.versoes, false);
    return true;
  }
  if (!n.textoCompilado) {
    deps.log?.("acervo: a fonte não traz o texto dos artigos desta lei", { sigla });
    return true;
  }
  try {
    const html = await baixarTextoCompilado(n.textoCompilado, { fetch: deps.fetch });
    const { dispositivos } = separarArtigos(html, { url: n.url, minimoDeArtigos: lei.artigos });
    await guardarDispositivos(deps.db, sigla, n.urn, dispositivos, true);
  } catch (e) {
    deps.log?.("acervo: a lei ficou fora da tabela de dispositivos", { sigla, erro: String(e) });
  }
  return true;
}

/**
 * Concilia as versões da fonte com as guardadas, numa transação por lei: a versão
 * que já está não se repete; a que mudou de texto ou de vigência é atualizada; a
 * nova entra. A guardada que deixou de valer na fonte (no texto compilado, a
 * redação que mudou) se encerra na véspera da cópia.
 */
async function guardarDispositivos(db: Database, sigla: string, urn: string, versoes: VersaoDoDispositivo[], soRedacaoAtual: boolean) {
  const vespera = somarDias(hojeEm(), -1);
  await db.transaction(async (tx) => {
    // Duas cargas da mesma lei ao mesmo tempo esperam uma a outra.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`acervo_dispositivos:${sigla}`}))`);
    const guardadas = await tx.select().from(acervoDispositivos).where(eq(acervoDispositivos.sigla, sigla));
    // A identidade da versão: a data, quando há; no texto compilado, o próprio texto da redação em vigor.
    const identidade = (chave: string, desde: string | null, h: string) => (desde ? `${chave}|${desde}` : `${chave}|${h}`);
    const porIdentidade = new Map(
      guardadas.filter((g) => g.soRedacaoAtual === soRedacaoAtual && (!soRedacaoAtual || g.vigenteAte === null)).map((g) => [identidade(g.chave, g.vigenteDesde, g.hash), g]),
    );
    const vistas = new Set<string>();
    const novas: (typeof acervoDispositivos.$inferInsert)[] = [];
    for (const v of versoes) {
      const chave = `dispositivo:${sigla}:${v.dispositivo}`;
      const h = hash(chave, v.desde, v.texto);
      const g = porIdentidade.get(identidade(chave, v.desde, h));
      if (!g) {
        novas.push({ chave, sigla, urn, dispositivo: v.dispositivo, texto: v.texto, vigenteDesde: v.desde, vigenteAte: v.ate, revogado: v.revogado, soRedacaoAtual, url: v.url, hash: h });
        continue;
      }
      vistas.add(g.id);
      if (g.texto !== v.texto || g.vigenteAte !== v.ate || g.revogado !== v.revogado || g.url !== v.url || g.urn !== urn) {
        await tx.update(acervoDispositivos).set({ texto: v.texto, vigenteAte: v.ate, revogado: v.revogado, url: v.url, urn, hash: h }).where(eq(acervoDispositivos.id, g.id));
      }
    }
    const encerradas = guardadas.filter((g) => g.vigenteAte === null && !vistas.has(g.id)).map((g) => g.id);
    for (let i = 0; i < encerradas.length; i += 1000) {
      await tx.update(acervoDispositivos).set({ vigenteAte: vespera }).where(inArray(acervoDispositivos.id, encerradas.slice(i, i + 1000)));
    }
    for (let i = 0; i < novas.length; i += 500) await tx.insert(acervoDispositivos).values(novas.slice(i, i + 500));
    // A fonte conferiu tudo o que está guardado desta lei agora.
    await tx.update(acervoDispositivos).set({ capturadoEm: new Date() }).where(eq(acervoDispositivos.sigla, sigla));
  });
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
  /** O dia da verificação (AAAA-MM-DD): a versão em vigor e o prazo da mudança recente contam a partir dele. */
  hoje: string;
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

/** O nome da lei como o motivo escreve, do que está guardado; sem ir à fonte. */
async function nomeDaNorma(ctx: Contexto, sigla: string): Promise<string> {
  const [n] = await ctx.db.select({ nome: acervoNormas.nome, apelido: acervoNormas.apelido }).from(acervoNormas).where(eq(acervoNormas.sigla, sigla));
  return n ? (n.apelido ?? n.nome) : sigla;
}

/**
 * Redação que começou a valer há menos que isto deixa o selo com ressalva: peças
 * em andamento podem ter sido escritas sob a anterior. Mudanças mais antigas só
 * aparecem no motivo, senão quase todo artigo alterado viraria ressalva.
 */
const MESES_DE_REDACAO_RECENTE = 12;
const SO_A_REDACAO_ATUAL = "A fonte só traz a redação atual, sem as versões anteriores: se o fato for antigo, confira a redação que valia na época.";

/**
 * A versão datada que valeu antes da atual (que começou em `desde`), lida direto da
 * tabela, e a frase que diz as duas vigências. `null` se a atual é a primeira guardada.
 * Só avisa: a versão que se aplica ao caso quem escolhe é o advogado.
 */
async function redacaoAnterior(ctx: Contexto, chave: string, desde: string): Promise<{ desde: string; texto: string } | null> {
  const [anterior] = await ctx.db
    .select({ desde: acervoDispositivos.vigenteDesde, ate: acervoDispositivos.vigenteAte })
    .from(acervoDispositivos)
    .where(and(eq(acervoDispositivos.chave, chave), eq(acervoDispositivos.soRedacaoAtual, false), isNotNull(acervoDispositivos.vigenteDesde), lt(acervoDispositivos.vigenteDesde, desde)))
    .orderBy(desc(acervoDispositivos.vigenteDesde))
    .limit(1);
  if (!anterior?.desde) return null;
  const ate = anterior.ate ?? somarDias(desde, -1);
  return { desde, texto: `A redação atual vale desde ${formatarDia(desde)}; a anterior valeu de ${formatarDia(anterior.desde)} a ${formatarDia(ate)}.` };
}

/**
 * A redação em vigor em `data` é diferente da de `hoje`? Compara o texto das duas
 * versões guardadas. `null` quando não dá para saber: o dispositivo não está na
 * tabela, não havia versão na data, ou a fonte só traz a redação atual.
 */
export async function redacaoDiferenteNaData(db: Database, chave: string, data: string, hoje: string = hojeEm()): Promise<boolean | null> {
  const atual = await dispositivoPelaChave(db, chave, hoje);
  if (!atual || atual.vigencia.soRedacaoAtual) return null;
  const naData = await dispositivoPelaChave(db, chave, data);
  if (!naData || naData.vigencia.soRedacaoAtual) return null;
  return naData.texto !== atual.texto;
}

async function dispositivo(ctx: Contexto, c: Citacao): Promise<Omit<CitacaoVerificada, "chave" | "trecho" | "inicio">> {
  const [, sigla, id] = c.chave.split(":") as [string, string, string];
  // Código revogado citado pelo ano antigo: o artigo não corresponde ao do código atual.
  if (sigla === "CPC-1973") return { selo: "com_ressalva", motivo: "Código de Processo Civil de 1973, revogado pelo CPC/2015: confira o artigo correspondente no código atual.", texto: null, fonte: null };
  if (sigla === "CC-1916") return { selo: "com_ressalva", motivo: "Código Civil de 1916, revogado pelo CC/2002: confira o artigo correspondente no código atual.", texto: null, fonte: null };
  const guardado = await dispositivoPelaChave(ctx.db, c.chave, ctx.hoje);
  if (guardado) {
    const fonte = { nome: FONTES.normas_leg, url: guardado.fonte.url, capturadoEm: guardado.fonte.capturadoEm };
    if (guardado.revogado) return { selo: "com_ressalva", motivo: guardado.vigencia.desde ? `Revogado em ${formatarDia(guardado.vigencia.desde)}.` : "Revogado.", texto: guardado.texto, fonte };
    const emVigor = `Em vigor no texto compilado do ${await nomeDaNorma(ctx, sigla)}.`;
    // O texto compilado não tem as versões antigas: a encerrada ali tem a data da cópia, não a da lei.
    if (guardado.vigencia.soRedacaoAtual) return { selo: "verificada", motivo: `${emVigor} ${SO_A_REDACAO_ATUAL}`, texto: guardado.texto, fonte };
    const mudanca = guardado.vigencia.desde ? await redacaoAnterior(ctx, c.chave, guardado.vigencia.desde) : null;
    if (!mudanca) return { selo: "verificada", motivo: emVigor, texto: guardado.texto, fonte };
    // Mudança recente: uma peça em andamento pode ter sido escrita sob a redação anterior.
    const recente = mudanca.desde > somarMeses(ctx.hoje, -MESES_DE_REDACAO_RECENTE);
    if (recente) return { selo: "com_ressalva", motivo: `${emVigor} ${mudanca.texto} A mudança tem menos de ${MESES_DE_REDACAO_RECENTE} meses: confira qual redação se aplica à data do fato.`, texto: guardado.texto, fonte };
    return { selo: "verificada", motivo: `${emVigor} ${mudanca.texto}`, texto: guardado.texto, fonte };
  }
  // Fora da tabela de dispositivos: a norma inteira, guardada ou baixada sob demanda.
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
 * do Perguntar não espera download). `hoje` fixa o dia da verificação (padrão: hoje).
 */
export async function verificarCitacoes(deps: DepsDoAcervo, organizationId: string, texto: string, opcoes: { soAcervo?: boolean; hoje?: string } = {}): Promise<CitacaoVerificada[]> {
  const ctx: Contexto = { ...deps, soAcervo: opcoes.soAcervo || (await ehDemonstracao(deps.db, organizationId)), ultimoNoBnp: 0, pedidosExternos: 0, normas: new Map(), hoje: opcoes.hoje ?? hojeEm() };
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
