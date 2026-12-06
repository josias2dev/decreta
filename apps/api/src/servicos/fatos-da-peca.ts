/**
 * Cada fato da peça aponta para o trecho: monta as fontes numeradas do processo,
 * pede à IA a ligação de cada afirmação e deixa o código conferir. Sem a IA
 * (cliente que recusou, IA desligada ou fora do ar), o código confere o que dá:
 * datas, valores, eventos, folhas e julgados. Na mesma rodada, a auditoria
 * assistida dos fundamentos liga cada afirmação jurídica à lei ou ao julgado que
 * a peça citou ou recuperou. O resultado fica guardado na peça.
 */
import { aSustentar, conferirFatos, conferirFundamentos, diaDoInstante, marcasDeFundamento, extrairCitacoes, formatarDia, type FatoListado, type FonteDoFundamento, type FundamentoListado, type VereditoDaSustentacao } from "@decreta/core";
import { acervoDocumentos, clientes, documentos, modelos, movimentacoes, organization, pecas, prazos, processos, publicacoes, withTenant, type ConferenciaDaPeca, type Database, type FundamentosDaPeca, type Tx } from "@decreta/db";
import { colherChamadas, conferirSustentacao, ligarFatosDaPeca, listarFundamentosDaPeca, tipoDePeca, type ChamadaDaIa, type FonteParaIa, type Ia, type ModeloParaIa } from "@decreta/ia";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { hashDoTexto } from "./acervo.ts";
import { calculosParaPeca } from "./calculos.ts";
import { semIa } from "./contexto.ts";
import { ehLiteral } from "./jurisprudencia.ts";
import { leiParaPeca } from "./lei-da-peca.ts";
import { dispositivoPelaChave } from "./leis.ts";
import { contaDoPrazo } from "./prazos.ts";
import { procedenciaDe } from "./procedencia.ts";
import { rotuloDoPrecedente } from "./radar.ts";

export class TextoMudou extends Error {}

/** O material que a peça pode usar, com a referência de cada fonte: é o que a IA aponta e o código confere. */
export async function fontesDaPeca(
  tx: Tx,
  a: { organizationId: string; processoId: string; prazo: typeof prazos.$inferSelect | null; tipo: string; instrucoes: string | null },
): Promise<{ fontes: FonteParaIa[]; eventos: number[] }> {
  const [p] = await tx.select({ processo: processos, cliente: clientes.nome, fuso: organization.timezone }).from(processos).leftJoin(clientes, eq(clientes.id, processos.clienteId)).leftJoin(organization, eq(organization.id, processos.organizationId)).where(eq(processos.id, a.processoId));
  if (!p) return { fontes: [], eventos: [] };
  const fuso = p.fuso ?? "America/Sao_Paulo";
  const [docs, pubs, movs, contas] = await Promise.all([
    tx
      .select({ id: documentos.id, nome: documentos.nome, evento: documentos.evento, texto: documentos.texto, alertas: documentos.alertas, paginas: documentos.paginas })
      .from(documentos)
      .where(and(eq(documentos.processoId, a.processoId), isNotNull(documentos.texto)))
      .orderBy(desc(documentos.createdAt))
      .limit(30),
    tx.select().from(publicacoes).where(eq(publicacoes.processoId, a.processoId)).orderBy(desc(publicacoes.disponibilizadaEm)).limit(10),
    tx.select().from(movimentacoes).where(eq(movimentacoes.processoId, a.processoId)).orderBy(desc(movimentacoes.em)).limit(120),
    calculosParaPeca(tx, a.processoId, a.tipo),
  ]);
  const fontes: FonteParaIa[] = docs.map((d, i) => ({ ref: `D${i + 1}`, tipo: "documento", rotulo: d.evento != null ? `${d.nome} · evento ${d.evento}` : d.nome, texto: d.texto ?? "", documentoId: d.id, nome: d.nome, evento: d.evento, paginas: d.paginas, alerta: d.alertas.length > 0 }));
  fontes.push(...pubs.map((x, i): FonteParaIa => ({ ref: `P${i + 1}`, tipo: "publicacao", rotulo: `Publicação de ${formatarDia(x.disponibilizadaEm)}`, texto: x.texto })));
  if (movs.length) {
    const linhas = movs.map((m) => `${formatarDia(diaDoInstante(m.em, fuso))}${m.evento != null ? ` (evento ${m.evento})` : ""}: ${m.titulo}${m.descricao ? `. ${m.descricao}` : ""}`);
    fontes.push({ ref: "A", tipo: "andamento", rotulo: "Andamentos do processo", texto: linhas.join("\n") });
  }
  const pr = p.processo;
  fontes.push({
    ref: "C",
    tipo: "cadastro",
    rotulo: "Cadastro do processo",
    texto: [`Número: ${pr.cnj ?? "sem número"}`, `Partes: ${pr.titulo}`, pr.classe && `Classe: ${pr.classe}`, pr.assunto && `Assunto: ${pr.assunto}`, (pr.orgao || pr.comarca) && `Juízo: ${[pr.orgao, pr.comarca].filter(Boolean).join(", ")}`, pr.valorCausa && `Valor da causa: R$ ${pr.valorCausa.replace(".", ",")}`, p.cliente && `Nosso cliente: ${p.cliente}`].filter(Boolean).join("\n"),
  });
  if (a.prazo) {
    const conta = await contaDoPrazo(tx, a.organizationId, a.prazo);
    fontes.push({ ref: "Z", tipo: "prazo", rotulo: "Conta do prazo", texto: [`${a.prazo.tipo}, vence em ${formatarDia(a.prazo.fim)}.`, conta.tempestividade].filter(Boolean).join("\n") });
  }
  fontes.push(...contas.map((k, i): FonteParaIa => ({ ref: `K${i + 1}`, tipo: "calculo", rotulo: `Memória de cálculo · ${k.titulo}`, texto: k.memoria })));
  if (a.instrucoes?.trim()) fontes.push({ ref: "I", tipo: "instrucoes", rotulo: "Instruções de quem pediu", texto: a.instrucoes.trim() });
  return { fontes, eventos: movs.map((m) => m.evento).filter((e): e is number => e != null) };
}

export interface DepsDosFatos {
  db: Database;
  ia: Ia | null;
  log: (msg: string, extra?: Record<string, unknown>) => void;
}

/** Quantas afirmações jurídicas a auditoria confere, no máximo: cada uma pode custar uma chamada de sustentação. */
const MAXIMO_DE_FUNDAMENTOS = 40;
/** Quantas sustentações rodam ao mesmo tempo: o botão espera por elas. */
const SUSTENTACOES_JUNTAS = 4;
/** Quantas fontes vão à IA da auditoria: a lei recuperada tem teto de 12, o resto vem do texto. */
const MAXIMO_DE_FONTES = 30;

/**
 * O que a peça citou ou recuperou, com o texto guardado: a lei recuperada para
 * ela (a mesma busca local de antes de escrever), os artigos e julgados citados
 * no texto e os julgados escolhidos do acervo. Revogado e cancelado não entram.
 * É o que a IA da auditoria pode apontar.
 */
async function fontesDosFundamentos(
  db: Database,
  a: { peca: typeof pecas.$inferSelect; instrucoes: string; fundamentoDoPrazo: string | null; modelos: ModeloParaIa[] },
  log: DepsDosFatos["log"],
): Promise<FonteDoFundamento[]> {
  const { peca } = a;
  const tipo = tipoDePeca(peca.tipo) ?? tipoDePeca("outro")!;
  const saida = new Map<string, FonteDoFundamento>();
  for (const l of await leiParaPeca(db, { tipo, instrucoes: a.instrucoes, estrategia: peca.estrategia, modelos: a.modelos, fundamentoDoPrazo: a.fundamentoDoPrazo }, log)) saida.set(l.chave, l);
  const citadas = [...new Set([...extrairCitacoes(peca.texto).map((c) => c.chave), ...peca.julgados.map((j) => j.chave)])];
  for (const chave of citadas.filter((c) => c.startsWith("dispositivo:") && !saida.has(c))) {
    const d = await dispositivoPelaChave(db, chave);
    if (d && !d.revogado) saida.set(chave, { chave, rotulo: d.rotulo, texto: d.texto });
  }
  const julgados = citadas.filter((c) => !c.startsWith("dispositivo:"));
  const docs = julgados.length ? await db.select().from(acervoDocumentos).where(inArray(acervoDocumentos.chave, julgados)) : [];
  for (const d of docs) if (!d.cancelado && d.texto?.trim()) saida.set(d.chave, { chave: d.chave, rotulo: rotuloDoPrecedente(d.chave), texto: d.texto });
  return [...saida.values()].slice(0, MAXIMO_DE_FONTES);
}

/** Roda `fn` em cada item, poucos de cada vez. */
async function emLotes<T, R>(itens: readonly T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const saida: R[] = [];
  for (let i = 0; i < itens.length; i += SUSTENTACOES_JUNTAS) saida.push(...(await Promise.all(itens.slice(i, i + SUSTENTACOES_JUNTAS).map(fn))));
  return saida;
}

/**
 * A auditoria assistida dos fundamentos, sobre o texto que a conferência dos
 * fatos deixou: a IA lista cada afirmação jurídica e a chave que a sustenta, o
 * código confere a chave e o trecho, e o segundo passo de IA diz se o trecho
 * sustenta a afirmação. Sem a IA, ou com ela falhando, nada é marcado e a peça
 * não fica conferida. Nunca lança.
 */
async function auditarFundamentos(
  deps: DepsDosFatos,
  a: { pecaId: string; texto: string; listados: Promise<FundamentoListado[]> | null; fontes: FonteDoFundamento[]; chamadas: ChamadaDaIa[]; semLigacao: FundamentosDaPeca["semLigacao"] },
  signal?: AbortSignal,
): Promise<{ texto: string; fundamentos: Omit<FundamentosDaPeca, "em" | "hashDoTexto"> }> {
  const vazio = { fundamentos: [], resumo: { fundamentados: 0, comRessalva: 0, aConferir: 0, semVeredito: 0 } };
  const procedencia = () => (a.chamadas.length ? procedenciaDe(a.chamadas) : null);
  if (!a.listados) return { texto: a.texto, fundamentos: { semLigacao: a.semLigacao, ...vazio, procedencia: procedencia() } };
  let listados: FundamentoListado[];
  try {
    listados = (await a.listados).slice(0, MAXIMO_DE_FUNDAMENTOS);
  } catch (err) {
    deps.log("a auditoria dos fundamentos falhou", { pecaId: a.pecaId, error: err instanceof Error ? err.message : String(err) });
    return { texto: a.texto, fundamentos: { semLigacao: "ia_falhou", ...vazio, procedencia: procedencia() } };
  }
  const entrada = { texto: a.texto, fontes: a.fontes, listados, ehLiteral };
  const pares = aSustentar(entrada);
  const vereditos = new Map<string, VereditoDaSustentacao>(
    await emLotes(pares, async (p): Promise<[string, VereditoDaSustentacao]> => {
      try {
        return [p.id, await colherChamadas(a.chamadas, () => conferirSustentacao(deps.ia!, { rotulo: p.rotulo, trecho: p.trecho, afirmacao: p.afirmacao }, signal))];
      } catch (err) {
        deps.log("a sustentação de um fundamento não foi conferida", { pecaId: a.pecaId, chave: p.chave, error: err instanceof Error ? err.message : String(err) });
        return [p.id, null];
      }
    }),
  );
  const r = conferirFundamentos({ ...entrada, vereditos });
  return { texto: r.texto, fundamentos: { semLigacao: null, fundamentos: r.fundamentos, resumo: r.resumo, procedencia: procedencia() } };
}

/**
 * Confere a peça e guarda o resultado: os fatos (marcas [A COMPROVAR: ...]) e,
 * na mesma rodada, a auditoria assistida dos fundamentos (marcas
 * [CONFERIR O FUNDAMENTO: ...]). As duas valem para o texto final, com as marcas
 * das duas; se ninguém mexeu nele desde a geração, as marcas fazem parte da
 * versão entregue. Devolve nulo quando a peça não existe; `TextoMudou` se alguém
 * salvou no meio.
 */
export async function conferirFatosDaPeca(deps: DepsDosFatos, organizationId: string, pecaId: string, signal?: AbortSignal): Promise<{ texto: string; conferencia: ConferenciaDaPeca; fundamentos: FundamentosDaPeca } | null> {
  const lido = await withTenant(deps.db, organizationId, async (tx) => {
    const [peca] = await tx.select().from(pecas).where(eq(pecas.id, pecaId));
    if (!peca) return null;
    const [prazo] = peca.prazoId ? await tx.select().from(prazos).where(eq(prazos.id, peca.prazoId)) : [];
    // O que a pessoa respondeu na estratégia é informação dela, como as instruções.
    const respostas = (peca.estrategia?.perguntas ?? []).map((q) => q.resposta).filter((r) => r.trim());
    const { fontes, eventos } = await fontesDaPeca(tx, { organizationId, processoId: peca.processoId, prazo: prazo ?? null, tipo: peca.tipo, instrucoes: [peca.instrucoes, ...respostas].filter(Boolean).join("\n") });
    const chaves = extrairCitacoes(peca.texto)
      .filter((c) => c.tipo !== "dispositivo")
      .map((c) => c.chave);
    const noAcervo = chaves.length ? await tx.select({ chave: acervoDocumentos.chave }).from(acervoDocumentos).where(inArray(acervoDocumentos.chave, chaves)) : [];
    const usados = peca.modelos.length ? await tx.select({ titulo: modelos.titulo, tese: modelos.tese, texto: modelos.texto }).from(modelos).where(inArray(modelos.id, peca.modelos)) : [];
    return { peca, prazo: prazo ?? null, fontes, eventos, modelos: usados, recusou: await semIa(tx, { processoId: peca.processoId }), aceitas: new Set([...noAcervo.map((d) => d.chave), ...peca.julgados.map((j) => j.chave)]) };
  });
  if (!lido) return null;
  const { peca } = lido;

  let listados: FatoListado[] | null = null;
  let semLigacao: ConferenciaDaPeca["semLigacao"] = lido.recusou ? "cliente_sem_ia" : deps.ia ? null : "ia_desligada";
  const chamadas: ChamadaDaIa[] = [];
  // A lista dos fundamentos sai junto com a dos fatos: as duas leem o texto como está.
  const chamadasDosFundamentos: ChamadaDaIa[] = [];
  const temTexto = !semLigacao && !!peca.texto.trim();
  // Falha ao juntar as fontes não derruba a conferência dos fatos: a auditoria sai como falha da IA.
  const fontesDosFund = temTexto ? fontesDosFundamentos(deps.db, { peca, instrucoes: [peca.instrucoes, lido.prazo?.tipo].filter(Boolean).join("\n"), fundamentoDoPrazo: lido.prazo?.fundamento ?? null, modelos: lido.modelos }, deps.log) : Promise.resolve([]);
  fontesDosFund.catch(() => {});
  const listadosDosFund = temTexto ? fontesDosFund.then((fontes) => colherChamadas(chamadasDosFundamentos, () => listarFundamentosDaPeca(deps.ia!, { texto: peca.texto, fontes }, signal))) : null;
  // Sem rejeição solta enquanto os fatos rodam: o erro é lido na auditoria.
  listadosDosFund?.catch(() => {});
  if (temTexto) {
    try {
      listados = await colherChamadas(chamadas, () => ligarFatosDaPeca(deps.ia!, { texto: peca.texto, fontes: lido.fontes }, signal));
    } catch (err) {
      semLigacao = "ia_falhou";
      deps.log("a ligação dos fatos falhou", { pecaId, error: err instanceof Error ? err.message : String(err) });
    }
  }

  // A marca da auditoria de outra rodada não é frase de fato: vai à conferência dos fatos como uma marca que ela já conhece, e volta depois.
  const marcas = marcasDeFundamento(peca.texto);
  let mascarado = peca.texto;
  for (const [i, m] of [...marcas.entries()].reverse()) mascarado = `${mascarado.slice(0, m.inicio)}[COMPLETAR: §${i}§]${mascarado.slice(m.fim)}`;
  const conferidos = conferirFatos({ texto: mascarado, fontes: lido.fontes, listados, eventos: lido.eventos, citacoesAceitas: lido.aceitas });
  const r = { ...conferidos, texto: conferidos.texto.replace(/\[COMPLETAR: §(\d+)§\]/g, (_, i: string) => marcas[Number(i)]!.trecho) };
  const auditada = await auditarFundamentos(
    deps,
    { pecaId, texto: r.texto, listados: listadosDosFund, fontes: await fontesDosFund.catch(() => []), chamadas: chamadasDosFundamentos, semLigacao: lido.recusou ? "cliente_sem_ia" : deps.ia ? null : "ia_desligada" },
    signal,
  );
  const em = new Date().toISOString();
  const hash = hashDoTexto(auditada.texto);
  const conferencia: ConferenciaDaPeca = { em, hashDoTexto: hash, semLigacao, fatos: r.fatos, avisos: r.avisos, resumo: r.resumo, procedencia: chamadas.length ? procedenciaDe(chamadas) : null };
  const fundamentos: FundamentosDaPeca = { em, hashDoTexto: hash, ...auditada.fundamentos };
  const texto = auditada.texto;
  const mudouOTexto = texto !== peca.texto;
  const gravou = await withTenant(deps.db, organizationId, (tx) =>
    tx
      .update(pecas)
      .set({
        conferencia,
        fundamentos,
        texto,
        // A marca é da entrega, não da pessoa: só depois de editar é que a versão da IA fica para trás.
        ...(peca.textoGerado === peca.texto ? { textoGerado: texto } : {}),
        // A revisão vale para o texto que a pessoa leu.
        ...(mudouOTexto && peca.situacao === "revisada" ? { situacao: "rascunho" as const, revisadaPor: null, revisadaEm: null } : {}),
      })
      .where(and(eq(pecas.id, pecaId), eq(pecas.texto, peca.texto)))
      .returning({ id: pecas.id }),
  );
  if (!gravou.length) throw new TextoMudou();
  return { texto, conferencia, fundamentos };
}
