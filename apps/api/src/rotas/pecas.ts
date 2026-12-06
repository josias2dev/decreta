import { aplicarTrocas, checarPeca, citacoesAConfirmar, conferirEstrategia, estadoDaConferencia, extrairCitacoes, marcarLeiSemFonte, semMarcasDaLei, type ConfirmacaoDeCitacao, type EstrategiaBruta, type EstrategiaDaPeca } from "@decreta/core";
import { acervoDocumentos, analises, documentos, modelos, pecas, prazos, processos, revisoesDePeca, withTenant, type VerificacaoDaPeca } from "@decreta/db";
import { MIME_DOCX, nomeDoArquivo } from "@decreta/documentos";
import { ajustarPeca, CATALOGO, colherChamadas, GRUPOS_DE_PECA, gerarPeca, IaRecusou, impressao, leiPermitidaNoPedido, pecaParaPrazo, proporEstrategia, RODAPE_IA, tipoDePeca, type ChamadaDaIa, type Ia } from "@decreta/ia";
import { procedenciaDe } from "../servicos/procedencia.ts";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import type { Hono } from "hono";
import { z } from "zod";
import { registrar } from "../auditoria.ts";
import { hashDoTexto } from "../servicos/acervo.ts";
import { analisar } from "../servicos/analises.ts";
import { paraQualificar, qualificacaoDasPartes } from "../servicos/cadastros.ts";
import { calculosParaPeca } from "../servicos/calculos.ts";
import { ClienteSemIa, contextoParaIa, semIa } from "../servicos/contexto.ts";
import { conferirFatosDaPeca, fontesDaPeca, TextoMudou } from "../servicos/fatos-da-peca.ts";
import { buscarJulgados, ForaDoAcervo, marcaDaTese, montarJulgados } from "../servicos/julgados-da-peca.ts";
import { leiParaPeca } from "../servicos/lei-da-peca.ts";
import { modelosParaPeca } from "../servicos/modelos.ts";
import { montarPedidoDePeca, sobreOCaso, verificarPeca, verificarPecaSemFalhar } from "../servicos/pecas.ts";
import { pessoasDoEscritorio } from "../servicos/pessoas.ts";
import { docxNoTimbre, timbreDoEscritorio } from "../servicos/timbre.ts";
import { comLimiteDaIa, corpo, falha, iaDaRota, id, ip, tenant, type Ambiente, type C, type DepsDasRotas } from "./base.ts";

/** A estratégia como a pessoa editou: a forma é conferida, o conteúdo é decisão dela. */
const estrategiaEditada = z.object({
  teoria: z.string().max(2000),
  teses: z
    .array(
      z.object({
        id: z.string().max(40),
        titulo: z.string().max(400),
        fundamento: z.string().max(2000),
        falta: z.string().max(500).nullable(),
        evidencias: z.array(z.object({ fonte: z.string().max(10).nullable(), rotulo: z.string().max(400), trecho: z.string().max(2000), confere: z.boolean(), documentoId: z.string().max(60).nullable(), folha: z.number().int().nullable() })).max(10),
      }),
    )
    .max(30),
  provas: z.array(z.object({ id: z.string().max(40), descricao: z.string().max(500), rotulo: z.string().max(400).nullable() })).max(30),
  capitulos: z.array(z.object({ id: z.string().max(40), titulo: z.string().max(300), resumo: z.string().max(1000) })).max(30),
  perguntas: z.array(z.object({ id: z.string().max(40), pergunta: z.string().max(500), muda: z.string().max(500), resposta: z.string().max(1000) })).max(10),
});

export function rotasDasPecas(app: Hono<Ambiente>, deps: DepsDasRotas) {
  const { db } = deps;

  app.get("/pecas/catalogo", (c) =>
    c.json({ total: CATALOGO.length, grupos: GRUPOS_DE_PECA.map((g) => ({ nome: g, tipos: CATALOGO.filter((t) => t.grupo === g).map((t) => ({ id: t.id, nome: t.nome })) })) }),
  );

  /** O que a tela Gerar peça precisa antes de gerar: o tipo sugerido pelo prazo e o que a IA vai ler. */
  app.get("/pecas/preparar", async (c) => {
    const prazoId = c.req.query("prazo");
    const processoIdPedido = c.req.query("processo");
    const tipoPedido = c.req.query("tipo");
    return tenant(c, deps, async (tx) => {
      const [prazo] = prazoId ? await tx.select().from(prazos).where(eq(prazos.id, prazoId)) : [];
      const processoId = prazo?.processoId ?? processoIdPedido;
      if (!processoId) falha(400, "sem_processo");
      const [p] = await tx.select().from(processos).where(eq(processos.id, processoId));
      if (!p) falha(404, "nao_encontrado");
      const docs = await tx
        .select({ nome: documentos.nome, evento: documentos.evento })
        .from(documentos)
        .where(and(eq(documentos.processoId, processoId), isNotNull(documentos.texto)))
        .orderBy(desc(documentos.createdAt))
        .limit(6);
      const [briefing] = prazo ? await tx.select({ id: analises.id }).from(analises).where(and(eq(analises.alvo, "prazo"), eq(analises.alvoId, prazo.id), eq(analises.acao, "briefing-prazo"), eq(analises.situacao, "pronto"))).limit(1) : [];
      const [contraria] = prazo ? await tx.select({ fonte: analises.fonte }).from(analises).where(and(eq(analises.alvo, "prazo"), eq(analises.alvoId, prazo.id), eq(analises.acao, "ler-peca-contraria"), eq(analises.situacao, "pronto"))).orderBy(desc(analises.createdAt)).limit(1) : [];
      const sugerido = prazo ? pecaParaPrazo(prazo.tipo) : tipoDePeca("outro")!;
      const [rascunho] = await tx.select().from(pecas).where(prazo ? eq(pecas.prazoId, prazo.id) : eq(pecas.processoId, processoId)).orderBy(desc(pecas.updatedAt)).limit(1);
      const tipo = (tipoPedido && tipoDePeca(tipoPedido)) || (rascunho && tipoDePeca(rascunho.tipo)) || sugerido;
      const doBanco = await modelosParaPeca(tx, { tipo: tipo.id, sobre: sobreOCaso(p, prazo?.tipo) });
      const contas = await calculosParaPeca(tx, p.id, tipo.id);
      // A estratégia aprovada na peça deste tipo ou, sem ela, a última que a IA propôs: gerar outra custa, e a pessoa pode ter saído da tela.
      const propostas = await tx
        .select({ conteudo: analises.conteudo })
        .from(analises)
        .where(and(eq(analises.alvo, prazo ? "prazo" : "processo"), eq(analises.alvoId, prazo?.id ?? p.id), eq(analises.acao, "estrategia-peca"), eq(analises.situacao, "pronto")))
        .orderBy(desc(analises.createdAt))
        .limit(10);
      const proposta = propostas.find((a) => a.conteudo.tipo === tipo.id)?.conteudo.estrategia as EstrategiaDaPeca | undefined;
      return c.json({
        processo: { id: p.id, titulo: p.titulo, cnj: p.cnj, tipo: p.tipo, orgao: p.orgao, semIa: await semIa(tx, { processoId: p.id }) },
        prazo: prazo ? { id: prazo.id, tipo: prazo.tipo, fim: prazo.fim } : null,
        tipoSugerido: sugerido.id,
        /** As partes como o cadastro diz: pessoa física ou jurídica nunca sai do texto. */
        partes: (await paraQualificar(tx, p.id)).partes,
        estrategia: (rascunho?.tipo === tipo.id ? rascunho.estrategia : null) ?? proposta ?? null,
        leu: [...docs.map((d) => (d.evento != null ? `${d.nome} · evento ${d.evento}` : d.nome)), ...(briefing ? ["Briefing do prazo"] : []), ...(contraria ? [`Pontos a rebater (${contraria.fonte})`] : []), ...contas.map((k) => `Memória de cálculo · ${k.titulo}`)],
        /** Os modelos do escritório que a IA vai seguir para o tipo escolhido. */
        modelos: doBanco.map((m) => ({ id: m.id, titulo: m.titulo })),
        ultima: rascunho ? { id: rascunho.id, titulo: rascunho.titulo, tipo: rascunho.tipo, instrucoes: rascunho.instrucoes, texto: rascunho.texto, situacao: rascunho.situacao, atualizadaEm: rascunho.updatedAt.toISOString() } : null,
      });
    });
  });

  app.get("/pecas/:id", async (c) => {
    const pecaId = id(c);
    return tenant(c, deps, async (tx) => {
      const [p] = await tx.select().from(pecas).where(eq(pecas.id, pecaId));
      if (!p) falha(404, "nao_encontrado");
      const pessoas = await pessoasDoEscritorio(db, tx, c.get("orgId"));
      const revisor = p.revisadaPor ? pessoas.get(p.revisadaPor) : undefined;
      const usados = p.modelos.length ? await tx.select({ id: modelos.id, titulo: modelos.titulo }).from(modelos).where(inArray(modelos.id, p.modelos)) : [];
      const revisoes = await tx.select().from(revisoesDePeca).where(eq(revisoesDePeca.pecaId, p.id)).orderBy(desc(revisoesDePeca.revisadaEm));
      const hash = hashDoTexto(p.texto);
      const verificacao = p.verificacao ? { ...p.verificacao, atual: p.verificacao.hashDoTexto === hash } : null;
      const conferencia = p.conferencia ? { ...p.conferencia, atual: p.conferencia.hashDoTexto === hash } : null;
      const fundamentos = p.fundamentos ? { ...p.fundamentos, atual: p.fundamentos.hashDoTexto === hash } : null;
      const pessoaDe = (userId: string | null) => {
        const x = userId ? pessoas.get(userId) : undefined;
        return x ? { id: x.id, nome: x.nome, apelido: x.apelido, iniciais: x.iniciais, oab: x.oab } : null;
      };
      return c.json({
        id: p.id,
        processoId: p.processoId,
        prazoId: p.prazoId,
        tipo: p.tipo,
        titulo: p.titulo,
        instrucoes: p.instrucoes,
        texto: p.texto,
        situacao: p.situacao,
        atualizadaEm: p.updatedAt.toISOString(),
        rodape: RODAPE_IA,
        /** Quem revisou, com a OAB, e quando: a peça gerada pela IA tem um advogado responsável. */
        revisao:
          p.situacao === "revisada" && p.revisadaEm
            ? { por: revisor ? { id: revisor.id, nome: revisor.nome, apelido: revisor.apelido, iniciais: revisor.iniciais, oab: revisor.oab } : null, em: p.revisadaEm.toISOString() }
            : null,
        modelos: usados,
        /** O registro de cada revisão, da mais nova à mais antiga, com quanto o texto se afastou da versão da IA. */
        revisoes: revisoes.map((r) => {
          const por = r.revisadaPor ? pessoas.get(r.revisadaPor) : undefined;
          return {
            id: r.id,
            em: r.revisadaEm.toISOString(),
            por: por ? { id: por.id, nome: por.nome, apelido: por.apelido, iniciais: por.iniciais, oab: por.oab } : null,
            geradaPorIa: r.textoGerado !== null,
            ...mudancaNaRevisao(r.textoGerado, r.textoFinal),
            /** As citações não verificadas que o advogado confirmou para esta revisão. */
            confirmacoes: r.confirmacoes.map((x) => ({ chave: x.chave, trecho: x.trecho, por: pessoaDe(x.por), em: x.em })),
          };
        }),
        semIa: await semIa(tx, { processoId: p.processoId }),
        /** A última verificação das citações; `atual` cai quando o texto muda depois dela. */
        verificacao,
        /** As partes como o cadastro diz, para a checagem da qualificação. */
        partes: (await paraQualificar(tx, p.processoId)).partes,
        geradaPorIa: p.textoGerado !== null,
        /** Cada fato ligado ao trecho; `atual` cai quando o texto muda depois da conferência. */
        conferencia,
        /** A auditoria assistida dos fundamentos; `atual` cai junto com as outras quando o texto muda. */
        fundamentos,
        /** Derivado aqui, das três conferências e das pendências do texto: ninguém marca à mão. */
        conferida: estadoDaConferencia({ texto: p.texto, verificacao, fatos: conferencia, fundamentos, demonstracao: c.get("demonstracao") }),
        /** Cada citação "não verificada" do texto atual, com quem a confirmou. Sem verificação atual, vazio. */
        aConfirmar: verificacao?.atual ? citacoesAConfirmar(verificacao.citacoes, p.confirmacoes).map((x) => ({ ...x, confirmacao: x.confirmacao && { por: pessoaDe(x.confirmacao.por), em: x.confirmacao.em } })) : [],
        estrategia: p.estrategia,
        julgados: p.julgados,
      });
    });
  });

  /**
   * Cada fato aponta para o trecho: a IA liga, o código confere e o que não
   * confere sai marcado no texto. Sem a IA, valem as conferências por código.
   * Na mesma rodada, a auditoria assistida dos fundamentos.
   */
  app.post("/pecas/:id/conferir-fatos", comLimiteDaIa(deps), async (c) => {
    const pecaId = id(c);
    const [antes] = await tenant(c, deps, (tx) => tx.select({ texto: pecas.texto, verificacao: pecas.verificacao }).from(pecas).where(eq(pecas.id, pecaId)));
    const r = await conferirFatosDaPeca({ db, ia: c.get("ia") ?? null, log: deps.log }, c.get("orgId"), pecaId, c.req.raw.signal).catch((err) => {
      if (err instanceof TextoMudou) falha(409, "texto_mudou", "O texto mudou enquanto a conferência rodava. Confira de novo.");
      throw err;
    });
    if (!r) falha(404, "nao_encontrado");
    // As marcas que a conferência pôs mudaram o texto: a verificação que valia continua valendo para o texto marcado.
    if (antes && r.texto !== antes.texto && antes.verificacao?.hashDoTexto === hashDoTexto(antes.texto)) await verificarPecaSemFalhar({ db, fetch: deps.captura.fetch, log: deps.log }, c.get("orgId"), pecaId, r.texto);
    await registrar(db, { organizationId: c.get("orgId"), userId: c.get("userId"), nome: c.get("userNome"), acao: "peca.fatos_conferidos", detalhes: { pecaId, ...r.conferencia.resumo, avisos: r.conferencia.avisos.length, fundamentos: r.fundamentos.resumo }, ip: ip(c) }, deps.log);
    return c.json({ texto: r.texto, conferencia: { ...r.conferencia, atual: true }, fundamentos: { ...r.fundamentos, atual: true } });
  });

  /** Antes de gerar: as teses com a evidência, as provas, os capítulos e as perguntas que mudam a peça. */
  app.post("/pecas/estrategia", comLimiteDaIa(deps), async (c) => {
    const ia = iaDaRota(c);
    const b = await corpo(c, z.object({ processoId: z.string().uuid(), prazoId: z.string().uuid().nullable().optional(), tipo: z.string().min(1).max(60), instrucoes: z.string().max(5000).default("") }));
    const tipo = tipoDePeca(b.tipo) ?? falha(422, "tipo_desconhecido");
    const orgId = c.get("orgId");
    const a = await analisar(db, {
      organizationId: orgId,
      alvo: b.prazoId ? "prazo" : "processo",
      alvoId: b.prazoId ?? b.processoId,
      acao: "estrategia-peca",
      userId: c.get("userId"),
      log: deps.log,
      preparar: async (tx) => {
        const [p] = await tx.select().from(processos).where(eq(processos.id, b.processoId));
        if (!p) return null;
        if (await semIa(tx, { processoId: p.id })) throw new ClienteSemIa();
        const [prazo] = b.prazoId ? await tx.select().from(prazos).where(eq(prazos.id, b.prazoId)) : [];
        if (b.prazoId && !prazo) return null;
        const montado = await montarPedidoDePeca(db, tx, { organizationId: orgId, nomeDoEscritorio: c.get("orgNome"), quem: { id: c.get("userId"), nome: c.get("userNome") }, processo: p, prazo: prazo ?? null, tipo, instrucoes: b.instrucoes });
        const { fontes } = await fontesDaPeca(tx, { organizationId: orgId, processoId: p.id, prazo: prazo ?? null, tipo: tipo.id, instrucoes: b.instrucoes });
        const jeito = montado.pedido.jeito;
        return {
          entrada: { fontes, briefing: montado.pedido.prazo?.briefing, jeito: jeito ? [jeito.estilo, jeito.teses].filter(Boolean).join("\n") : null, qualificar: await paraQualificar(tx, p.id) },
          base: impressao(fontes.map((f) => f.ref + f.texto.length), b.instrucoes),
          fonte: "Autos",
        };
      },
      executar: async (e) => {
        const qualificacao = await qualificacaoDasPartes({ fetch: deps.captura.fetch, log: deps.log }, e.qualificar, c.get("demonstracao"));
        const bruta: EstrategiaBruta = await proporEstrategia(ia, { tipo, instrucoes: b.instrucoes, qualificacao, briefing: e.briefing, jeito: e.jeito, fontes: e.fontes }, c.req.raw.signal);
        return { tipo: tipo.id, estrategia: conferirEstrategia(bruta, e.fontes) };
      },
    });
    if (!a) falha(404, "nao_encontrado");
    return c.json({ situacao: a.situacao, estrategia: (a.conteudo.estrategia as EstrategiaDaPeca | undefined) ?? null, recusa: (a.conteudo.recusa as string | undefined) ?? null });
  });

  /**
   * Ajuste por conversa: a IA devolve as trocas, o código aplica, e nada é salvo:
   * a tela mostra o antes e o depois e a pessoa decide. Com `base`, o ajuste parte
   * da proposta anterior, ainda não aplicada.
   */
  app.post("/pecas/:id/ajuste", comLimiteDaIa(deps), async (c) => {
    const ia = iaDaRota(c);
    const pecaId = id(c);
    const b = await corpo(c, z.object({ pedido: z.string().trim().min(3).max(2000), base: z.string().max(400_000).optional(), anteriores: z.array(z.string().max(2000)).max(10).default([]) }));
    const lido = await tenant(c, deps, async (tx) => {
      const [p] = await tx.select({ texto: pecas.texto, processoId: pecas.processoId, tipo: pecas.tipo, instrucoes: pecas.instrucoes }).from(pecas).where(eq(pecas.id, pecaId));
      if (!p) falha(404, "nao_encontrado");
      const ctx = await contextoParaIa(tx, p.processoId, { documentos: true });
      return { texto: p.texto, tipo: tipoDePeca(p.tipo) ?? tipoDePeca("outro")!, instrucoes: p.instrucoes, contexto: ctx?.texto ?? "", qualificar: await paraQualificar(tx, p.processoId) };
    });
    const qualificacao = await qualificacaoDasPartes({ fetch: deps.captura.fetch, log: deps.log }, lido.qualificar, c.get("demonstracao"));
    const base = b.base ?? lido.texto;
    // A lei do ajuste vem da base de leis, pelo que o advogado pede agora.
    const leis = await leiParaPeca(db, { tipo: lido.tipo, instrucoes: b.pedido }, deps.log);
    let proposta: Awaited<ReturnType<typeof ajustarPeca>>;
    try {
      proposta = await ajustarPeca(ia, { pedido: b.pedido, anteriores: b.anteriores, texto: base, contextoDoProcesso: lido.contexto, qualificacao, leis }, c.req.raw.signal);
    } catch (err) {
      if (err instanceof IaRecusou) return c.json({ texto: null, resumo: null, naoAplicadas: [], avisos: [], recusa: err.motivo });
      deps.log("o ajuste da peça falhou", { pecaId, error: err instanceof Error ? err.message : String(err) });
      falha(503, "ia_falhou", "A IA não respondeu agora. Tente de novo em instantes.");
    }
    const aplicado = aplicarTrocas(base, proposta.trocas);
    const { naoAplicadas } = aplicado;
    // O artigo novo fora da lei recuperada, dos autos e do pedido sai marcado na proposta. O que já estava no texto fica como está.
    const permitidas = leiPermitidaNoPedido({ tipo: lido.tipo, instrucoes: `${lido.instrucoes}\n${b.pedido}`, contextoDoProcesso: `${lido.contexto}\n${base}`, leis });
    const texto = marcarLeiSemFonte(aplicado.texto, permitidas);
    // A regra de ouro no ajuste: julgado novo que não está no acervo vem com aviso.
    const antes = new Set(extrairCitacoes(base).map((x) => x.chave));
    const novas = extrairCitacoes(texto).filter((x) => x.tipo !== "dispositivo" && !antes.has(x.chave));
    const noAcervo = novas.length ? await db.select({ chave: acervoDocumentos.chave }).from(acervoDocumentos).where(inArray(acervoDocumentos.chave, novas.map((x) => x.chave))) : [];
    const avisos = novas.filter((x) => !noAcervo.some((d) => d.chave === x.chave)).map((x) => `A IA escreveu ${x.trecho} por conta própria, e ele não está no acervo. Peça o julgado pela lista do acervo.`);
    return c.json({ texto, resumo: proposta.resumo, naoAplicadas, avisos, recusa: null });
  });

  const dadosDaPecaParaJulgados = (c: C, pecaId: string) =>
    tenant(c, deps, async (tx) => {
      const [p] = await tx.select({ texto: pecas.texto, julgados: pecas.julgados, situacao: pecas.situacao, processoId: pecas.processoId }).from(pecas).where(eq(pecas.id, pecaId));
      if (!p) falha(404, "nao_encontrado");
      const [pr] = await tx.select({ tribunal: processos.tribunal }).from(processos).where(eq(processos.id, p.processoId));
      return { ...p, tribunal: pr?.tribunal ?? null, podeLer: !(await semIa(tx, { processoId: p.processoId })) };
    });

  /** Os candidatos do acervo para a tese, com o selo e o papel de cada um. Tudo local; a IA só lê o que o acervo achou. */
  app.post("/pecas/:id/julgados/buscar", comLimiteDaIa(deps), async (c) => {
    const pecaId = id(c);
    const b = await corpo(c, z.object({ tese: z.string().trim().min(3).max(300) }));
    const p = await dadosDaPecaParaJulgados(c, pecaId);
    return c.json(await buscarJulgados({ db, ia: c.get("ia") ?? null, log: deps.log }, { tese: b.tese, tribunalDoProcesso: p.tribunal, podeLer: p.podeLer }, c.req.raw.signal));
  });

  /** A pessoa escolheu: o servidor monta a citação a partir do banco e troca a marca. O modelo não escreve nada aqui. */
  app.post("/pecas/:id/julgados/inserir", comLimiteDaIa(deps), async (c) => {
    const pecaId = id(c);
    const b = await corpo(c, z.object({ tese: z.string().trim().min(1).max(300), escolhidos: z.array(z.object({ chave: z.string().regex(/^[a-z_]+:[A-Z0-9]+:\d+$/), trecho: z.string().trim().min(1).max(4000) })).min(1).max(4) }));
    const p = await dadosDaPecaParaJulgados(c, pecaId);
    const marca = marcaDaTese(p.texto, b.tese) ?? falha(409, "marca_fora_do_texto", "Esta marca já não está no texto. Abra a peça de novo.");
    const r = await montarJulgados({ db, ia: c.get("ia") ?? null }, { texto: p.texto, tese: b.tese, marca, escolhidos: b.escolhidos, podeLer: p.podeLer }, c.req.raw.signal).catch((err) => {
      if (err instanceof ForaDoAcervo) falha(422, "fora_do_acervo", "Este julgado não está no acervo: a citação só sai do que está guardado.");
      throw err;
    });
    const gravou = await tenant(c, deps, (tx) =>
      tx
        .update(pecas)
        .set({ texto: r.texto, julgados: [...p.julgados, ...r.julgados], ...(p.situacao === "revisada" ? { situacao: "rascunho" as const, revisadaPor: null, revisadaEm: null } : {}) })
        .where(and(eq(pecas.id, pecaId), eq(pecas.texto, p.texto)))
        .returning({ id: pecas.id }),
    );
    if (!gravou.length) falha(409, "texto_mudou", "O texto mudou enquanto o julgado era conferido. Tente de novo.");
    // A citação mudou o texto: a verificação é refeita sobre ele, como ao fim de gerar.
    await verificarPecaSemFalhar({ db, fetch: deps.captura.fetch, log: deps.log }, c.get("orgId"), pecaId, r.texto);
    await registrar(db, { organizationId: c.get("orgId"), userId: c.get("userId"), nome: c.get("userNome"), acao: "peca.julgado_inserido", detalhes: { pecaId, chaves: r.julgados.map((j) => j.chave), selos: r.julgados.map((j) => j.selo) }, ip: ip(c) }, deps.log);
    return c.json({ texto: r.texto, julgados: r.julgados });
  });

  /** "Verificar peça": cada citação do texto com o selo, conferida no acervo. Fica guardada na peça. */
  app.post("/pecas/:id/verificar", async (c) => {
    const pecaId = id(c);
    const [peca] = await tenant(c, deps, (tx) => tx.select({ texto: pecas.texto }).from(pecas).where(eq(pecas.id, pecaId)));
    if (!peca) falha(404, "nao_encontrado");
    const verificacao = await verificarPeca({ db, fetch: deps.captura.fetch, log: deps.log }, c.get("orgId"), pecaId, peca.texto);
    await registrar(db, { organizationId: c.get("orgId"), userId: c.get("userId"), nome: c.get("userNome"), acao: "peca.verificada", detalhes: { pecaId, ...verificacao.resumo }, ip: ip(c) }, deps.log);
    return c.json({ verificadaEm: verificacao.em, resumo: verificacao.resumo, citacoes: verificacao.citacoes });
  });

  /**
   * O advogado confirma uma citação "não verificada" do texto atual: grava quem e
   * quando. A confirmação vale pela chave e pelo trecho, enquanto a citação
   * continuar igual no texto; entra no registro da revisão.
   */
  app.post("/pecas/:id/citacoes/confirmar", async (c) => {
    const pecaId = id(c);
    const b = await corpo(c, z.object({ chave: z.string().trim().min(1).max(200), trecho: z.string().trim().min(1).max(500) }));
    const confirmacao = await tenant(c, deps, async (tx) => {
      if (!(await pessoasDoEscritorio(db, tx, c.get("orgId"))).get(c.get("userId"))?.oab) falha(403, "sem_oab", "Só advogado com OAB cadastrada no perfil confirma uma citação da peça.");
      const [p] = await tx.select({ texto: pecas.texto, verificacao: pecas.verificacao, confirmacoes: pecas.confirmacoes }).from(pecas).where(eq(pecas.id, pecaId));
      if (!p) falha(404, "nao_encontrado");
      const atual = p.verificacao?.hashDoTexto === hashDoTexto(p.texto) ? p.verificacao : null;
      // A mesma regra de "mesma citação" da lista: a confirmação pedida casa com a citação do texto.
      const alvo = atual ? citacoesAConfirmar(atual.citacoes, [{ ...b, por: "", em: "" }]).find((x) => x.confirmacao) : undefined;
      if (!alvo) falha(409, "citacao_fora_do_texto", "Esta citação não está entre as não verificadas do texto atual. Verifique as citações de novo.");
      const nova: ConfirmacaoDeCitacao = { chave: alvo.chave, trecho: alvo.trecho, por: c.get("userId"), em: new Date().toISOString() };
      const outras = p.confirmacoes.filter((x) => !(x.chave === nova.chave && x.trecho === nova.trecho));
      await tx.update(pecas).set({ confirmacoes: [...outras, nova] }).where(eq(pecas.id, pecaId));
      return nova;
    });
    await registrar(db, { organizationId: c.get("orgId"), userId: c.get("userId"), nome: c.get("userNome"), acao: "peca.citacao_confirmada", detalhes: { pecaId, chave: confirmacao.chave, trecho: confirmacao.trecho }, ip: ip(c) }, deps.log);
    return c.json({ ok: true, em: confirmacao.em });
  });

  /** As duas versões de uma revisão: a que a IA entregou e a que a pessoa revisou. */
  app.get("/pecas/:id/revisoes/:revisao", async (c) => {
    const pecaId = id(c);
    const revisaoId = id(c, "revisao");
    return tenant(c, deps, async (tx) => {
      const [r] = await tx
        .select({ id: revisoesDePeca.id, textoGerado: revisoesDePeca.textoGerado, textoFinal: revisoesDePeca.textoFinal })
        .from(revisoesDePeca)
        .where(and(eq(revisoesDePeca.id, revisaoId), eq(revisoesDePeca.pecaId, pecaId)));
      if (!r) falha(404, "nao_encontrado");
      return c.json(r);
    });
  });

  const pedidoDePeca = z.object({
    processoId: z.string().uuid(),
    prazoId: z.string().uuid().nullable().optional(),
    tipo: z.string().min(1).max(60),
    instrucoes: z.string().max(5000).default(""),
    /** Refazer em cima de uma peça existente (o "Gerar de novo"). */
    pecaId: z.string().uuid().nullable().optional(),
    /** A estratégia que a pessoa aprovou, como ela editou. */
    estrategia: estrategiaEditada.nullable().optional(),
  });

  /** Gera a peça com a IA, com o texto chegando aos poucos. O id da peça vai no cabeçalho `x-peca-id`. */
  app.post("/pecas", comLimiteDaIa(deps), async (c) => {
    const ia = iaDaRota(c);
    const b = await corpo(c, pedidoDePeca);
    const tipo = tipoDePeca(b.tipo) ?? falha(422, "tipo_desconhecido");
    const preparado = await tenant(c, deps, async (tx) => {
      const [p] = await tx.select().from(processos).where(eq(processos.id, b.processoId));
      if (!p) falha(404, "processo_nao_encontrado");
      const [prazo] = b.prazoId ? await tx.select().from(prazos).where(eq(prazos.id, b.prazoId)) : [];
      const montado = await montarPedidoDePeca(db, tx, { organizationId: c.get("orgId"), nomeDoEscritorio: c.get("orgNome"), quem: { id: c.get("userId"), nome: c.get("userNome") }, processo: p, prazo: prazo ?? null, tipo, instrucoes: b.instrucoes });
      const qualificar = await paraQualificar(tx, p.id);
      const valores = { tipo: tipo.id, titulo: montado.titulo, instrucoes: b.instrucoes, texto: "", textoGerado: null, procedencia: null, situacao: "rascunho" as const, criadaPor: c.get("userId"), revisadaPor: null, revisadaEm: null, modelos: montado.modelos, conferencia: null, fundamentos: null, confirmacoes: [], estrategia: b.estrategia ?? null, julgados: [] };
      const pecaId = b.pecaId
        ? (await tx.update(pecas).set(valores).where(eq(pecas.id, b.pecaId)).returning({ id: pecas.id }))[0]?.id
        : (await tx.insert(pecas).values({ organizationId: c.get("orgId"), processoId: p.id, prazoId: prazo?.id ?? null, ...valores }).returning({ id: pecas.id }))[0]?.id;
      if (!pecaId) falha(404, "nao_encontrado");
      return { pecaId, pedido: montado.pedido, qualificar };
    });
    // A Receita é consultada fora da transação: pode levar alguns segundos.
    const qualificacao = await qualificacaoDasPartes({ fetch: deps.captura.fetch, log: deps.log }, preparado.qualificar, c.get("demonstracao"));
    // Antes de escrever, a lei: o servidor busca na base de leis, e a IA cita só o que veio.
    const leis = await leiParaPeca(db, { tipo, instrucoes: b.instrucoes, estrategia: b.estrategia ?? null, modelos: preparado.pedido.modelos, fundamentoDoPrazo: preparado.pedido.prazo?.fundamento }, deps.log);
    await registrar(db, { organizationId: c.get("orgId"), userId: c.get("userId"), nome: c.get("userNome"), acao: "peca.gerada", detalhes: { pecaId: preparado.pecaId, tipo: tipo.id }, ip: ip(c) }, deps.log);
    return transmitirPeca(c, deps, ia, preparado.pecaId, { ...preparado.pedido, qualificacao, estrategia: b.estrategia ?? null, leis });
  });

  /** Peça escrita à mão, sem a IA: guarda o texto e devolve o id. */
  app.post("/pecas/manual", async (c) => {
    const b = await corpo(c, z.object({ processoId: z.string().uuid(), prazoId: z.string().uuid().nullable().optional(), tipo: z.string().min(1).max(60), texto: z.string().max(400_000) }));
    const tipo = tipoDePeca(b.tipo) ?? falha(422, "tipo_desconhecido");
    const pecaId = await tenant(c, deps, async (tx) => {
      const [p] = await tx.select().from(processos).where(eq(processos.id, b.processoId));
      if (!p) falha(404, "processo_nao_encontrado");
      const [prazo] = b.prazoId ? await tx.select({ id: prazos.id }).from(prazos).where(eq(prazos.id, b.prazoId)) : [];
      const [linha] = await tx
        .insert(pecas)
        .values({ organizationId: c.get("orgId"), processoId: p.id, prazoId: prazo?.id ?? null, tipo: tipo.id, titulo: `${tipo.nome} · ${p.titulo.split(" × ")[0]}`, instrucoes: "", texto: b.texto, situacao: "rascunho", criadaPor: c.get("userId") })
        .returning({ id: pecas.id });
      return linha!.id;
    });
    await registrar(db, { organizationId: c.get("orgId"), userId: c.get("userId"), nome: c.get("userNome"), acao: "peca.escrita", detalhes: { pecaId, tipo: tipo.id }, ip: ip(c) }, deps.log);
    return c.json({ id: pecaId }, 201);
  });

  /**
   * Salva o texto, o título ou a situação. Marcar como revisada grava quem e
   * quando, e guarda no registro a versão da IA e a revisada; mudar o texto de
   * uma peça revisada a devolve a rascunho, porque a revisão vale para o texto
   * que a pessoa leu. Com `ajuste`, o texto veio de um ajuste da IA aplicado: as
   * citações são conferidas de novo, como ao fim de gerar. A edição à mão não
   * confere: a verificação caduca até alguém verificar.
   *
   * O portão da revisão: o DOCX sai sempre, mas a revisão só passa com cada
   * citação "não verificada" do texto confirmada pelo advogado, uma a uma. Texto
   * com citação e verificação velha pede a verificação antes.
   */
  app.put("/pecas/:id", async (c) => {
    const pecaId = id(c);
    const { ajuste, ...b } = await corpo(c, z.object({ texto: z.string().max(400_000).optional(), titulo: z.string().trim().min(2).max(300).optional(), situacao: z.enum(["rascunho", "revisada"]).optional(), ajuste: z.literal(true).optional() }));
    const r = await tenant(c, deps, async (tx) => {
      const [atual] = await tx.select({ texto: pecas.texto, situacao: pecas.situacao, textoGerado: pecas.textoGerado, procedencia: pecas.procedencia, verificacao: pecas.verificacao, confirmacoes: pecas.confirmacoes }).from(pecas).where(eq(pecas.id, pecaId));
      if (!atual) return null;
      const valores: Partial<typeof pecas.$inferInsert> = { ...b };
      const textoMudou = b.texto !== undefined && b.texto !== atual.texto;
      let revisao: Record<string, unknown> | null = null;
      if (b.situacao === "revisada") {
        // O registro de revisão é de advogado: quem não tem OAB no perfil não assina a revisão.
        if (!(await pessoasDoEscritorio(db, tx, c.get("orgId"))).get(c.get("userId"))?.oab) falha(403, "sem_oab", "Só advogado com OAB cadastrada no perfil registra a revisão da peça.");
        const textoFinal = b.texto ?? atual.texto;
        const confirmadas = portaoDaRevisao(textoFinal, atual.verificacao, atual.confirmacoes);
        const agora = new Date();
        Object.assign(valores, { revisadaPor: c.get("userId"), revisadaEm: agora });
        const [linha] = await tx
          .insert(revisoesDePeca)
          .values({ organizationId: c.get("orgId"), pecaId, textoGerado: atual.textoGerado, procedencia: atual.procedencia, textoFinal, confirmacoes: confirmadas, revisadaPor: c.get("userId"), revisadaEm: agora })
          .returning({ id: revisoesDePeca.id });
        revisao = { revisaoId: linha!.id, geradaPorIa: atual.textoGerado !== null, ...mudancaNaRevisao(atual.textoGerado, textoFinal), ...(confirmadas.length ? { citacoesConfirmadas: confirmadas.length } : {}) };
      } else if (b.situacao === "rascunho" || (textoMudou && atual.situacao === "revisada")) Object.assign(valores, { situacao: "rascunho", revisadaPor: null, revisadaEm: null });
      await tx.update(pecas).set(valores).where(eq(pecas.id, pecaId));
      return { situacao: valores.situacao ?? atual.situacao, revisao };
    });
    if (!r) falha(404, "nao_encontrado");
    if (ajuste && b.texto !== undefined) await verificarPecaSemFalhar({ db, fetch: deps.captura.fetch, log: deps.log }, c.get("orgId"), pecaId, b.texto);
    if (r.revisao) await registrar(db, { organizationId: c.get("orgId"), userId: c.get("userId"), nome: c.get("userNome"), acao: "peca.revisada", detalhes: { pecaId, ...r.revisao }, ip: ip(c) }, deps.log);
    return c.json({ ok: true, situacao: r.situacao });
  });

  /** O DOCX no timbre do escritório. */
  app.get("/pecas/:id/docx", async (c) => {
    const pecaId = id(c);
    const { peca, timbre, partes } = await tenant(c, deps, async (tx) => {
      const [p] = await tx.select().from(pecas).where(eq(pecas.id, pecaId));
      if (!p) falha(404, "nao_encontrado");
      return { peca: p, timbre: await timbreDoEscritorio(tx, c.get("orgId"), c.get("orgNome")), partes: (await paraQualificar(tx, p.processoId)).partes };
    });
    const docx = await docxNoTimbre(deps.arquivos, timbre, { titulo: peca.titulo, texto: peca.texto });
    // A checagem não barra o download, mas fica registrado o que estava em aberto.
    await registrar(db, { organizationId: c.get("orgId"), userId: c.get("userId"), nome: c.get("userNome"), acao: "peca.baixada", detalhes: { pecaId, pendencias: checarPeca(peca.texto, { partes, citacoes: peca.verificacao?.hashDoTexto === hashDoTexto(peca.texto) ? peca.verificacao.citacoes : undefined, demonstracao: c.get("demonstracao") }).length }, ip: ip(c) }, deps.log);
    return new Response(docx, {
      headers: {
        "content-type": MIME_DOCX,
        "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(nomeDoArquivo(peca.titulo))}`,
        "cache-control": "no-store",
      },
    });
  });
}

/**
 * O portão da revisão (decisão de 06/12/2026): cada citação "não verificada" do
 * texto a revisar precisa da confirmação do advogado. Texto com citação e sem
 * verificação atual não passa: não dá para saber o selo. Devolve as
 * confirmações que valem para esta revisão, para o registro.
 */
function portaoDaRevisao(texto: string, verificacao: VerificacaoDaPeca | null, confirmacoes: readonly ConfirmacaoDeCitacao[]): ConfirmacaoDeCitacao[] {
  if (!extrairCitacoes(semMarcasDaLei(texto)).length) return [];
  if (!verificacao || verificacao.hashDoTexto !== hashDoTexto(texto)) falha(409, "verificacao_desatualizada", "O texto mudou depois da verificação das citações. Verifique as citações antes de marcar como revisada.");
  const lista = citacoesAConfirmar(verificacao.citacoes, confirmacoes);
  const faltam = lista.filter((x) => !x.confirmacao).length;
  if (faltam) falha(409, "citacoes_a_confirmar", `Confirme, uma a uma, as citações não verificadas antes de marcar como revisada. ${faltam === 1 ? "Falta 1." : `Faltam ${faltam}.`}`);
  return lista.map((x) => x.confirmacao!);
}

/** Parágrafos da peça, sem diferença de espaços. */
const paragrafos = (texto: string) =>
  texto
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);

/**
 * Quanto a versão revisada se afastou da versão da IA, em parágrafos: os da
 * final que não estavam na da IA (novos ou reescritos). Sem versão da IA
 * (peça à mão), todos contam como da pessoa.
 */
function mudancaNaRevisao(textoGerado: string | null, textoFinal: string): { paragrafos: number; mudaram: number } {
  const final = paragrafos(textoFinal);
  const daIa = new Set(textoGerado === null ? [] : paragrafos(textoGerado));
  return { paragrafos: final.length, mudaram: final.filter((p) => !daIa.has(p)).length };
}

/** Quanto a geração espera a verificação antes de fechar: com o acervo guardado leva milissegundos; com fonte externa lenta, não segura a tela. */
const ESPERA_DA_VERIFICACAO_MS = 20_000;

function transmitirPeca(c: C, deps: DepsDasRotas, ia: Ia, pecaId: string, pedido: Parameters<typeof gerarPeca>[1]) {
  const orgId = c.get("orgId");
  const chamadas: ChamadaDaIa[] = [];
  const r = colherChamadas(chamadas, () => gerarPeca(ia, pedido, c.req.raw.signal));
  const encoder = new TextEncoder();
  let texto = "";
  /** Só o que veio da IA, sem o aviso de queda: a versão gerada do registro de revisão. */
  let daIa = "";
  let gravadoEm = Date.now();
  const gravar = (fim = false) =>
    withTenant(deps.db, orgId, (tx) =>
      tx
        .update(pecas)
        .set(fim ? { texto, textoGerado: daIa || null, procedencia: procedenciaDe(chamadas) } : { texto })
        .where(eq(pecas.id, pecaId)),
    ).catch(() => {});
  const corpoDaResposta = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const pedaco of r.textStream) {
          texto += pedaco;
          daIa += pedaco;
          controller.enqueue(encoder.encode(pedaco));
          // Grava de tempos em tempos: se a pessoa fechar a tela, o rascunho fica.
          if (Date.now() - gravadoEm > 4_000) {
            gravadoEm = Date.now();
            void gravar();
          }
        }
      } catch (err) {
        deps.log("geração de peça caiu", { pecaId, error: err instanceof Error ? err.message : String(err) });
        const aviso = texto ? "\n\n[A geração parou no meio. Gere de novo ou continue editando.]" : "Não consegui gerar a peça agora. Tente de novo em instantes.";
        texto += aviso;
        controller.enqueue(encoder.encode(aviso));
      } finally {
        // O artigo fora da lei recuperada, dos autos e das instruções ganha a marca no texto gravado. A tela já recebeu o
        // texto aos pedaços; o final, com a marca, ela lê da peça, como lê o da conferência dos fatos.
        const permitidas = leiPermitidaNoPedido(pedido);
        texto = marcarLeiSemFonte(texto, permitidas);
        daIa = marcarLeiSemFonte(daIa, permitidas);
        await gravar(true);
        // A peça nasce verificada: o texto só termina de chegar depois do selo de cada citação. Fonte externa
        // lenta não segura a tela: passado o limite, a verificação termina e grava sozinha, depois de fechar.
        await Promise.race([verificarPecaSemFalhar({ db: deps.db, fetch: deps.captura.fetch, log: deps.log }, orgId, pecaId, texto), Bun.sleep(ESPERA_DA_VERIFICACAO_MS)]);
        controller.close();
      }
    },
  });
  return new Response(corpoDaResposta, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-cache", "x-peca-id": pecaId } });
}

