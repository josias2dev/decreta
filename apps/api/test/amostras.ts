/**
 * Gera as respostas de exemplo da API (apps/web/e2e/amostras) a partir da
 * demonstração, num banco de teste. As telas são testadas com elas.
 *
 *   TEST_OWNER_URL=... bun apps/api/test/amostras.ts
 */
import { setSystemTime } from "bun:test";
import { dvCnj } from "@decreta/core";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { acervoDocumentos } from "@decreta/db";
import { createTestDatabase } from "@decreta/db/testing";
import { armazenamentoEmMemoria } from "@decreta/documentos";
import { createApp } from "../src/app.ts";
import { createAuth } from "../src/auth.ts";
import { criarDemonstracao, documentoValido } from "../src/demonstracao.ts";
import { createLogMailer } from "../src/email.ts";
import { readEnv } from "../src/env.ts";
import { createRotas } from "../src/rotas/index.ts";
import { conferirPastaDe } from "../src/servicos/conferencia.ts";
import { sugerirPrazoDaPublicacao } from "../src/servicos/prazos.ts";
import { lerSentencaDaPublicacao } from "../src/servicos/sentencas.ts";
import { iaFalsa, type Passo } from "./ia-falsa.ts";

/** Um prazo da lista. */
type Item = { tipo: string; processo: { titulo: string } };

// O relógio das telas de teste (e2e/apoio.ts): "hoje", "amanhã" e "vencido" saem iguais em qualquer dia.
setSystemTime(new Date("2026-10-29T09:30:00-03:00"));

const DESTINO = fileURLToPath(new URL("../../web/e2e/amostras/", import.meta.url));
const t = await createTestDatabase();
try {
  const env = readEnv({ DATABASE_URL: "postgres://unused@localhost/unused", BETTER_AUTH_SECRET: randomBytes(32).toString("hex"), BETTER_AUTH_URL: "http://localhost:8787" });
  const arquivos = armazenamentoEmMemoria();
  const auth = createAuth(t.db, env);
  const { organizationId } = await criarDemonstracao(t.db, auth, { hoje: "2026-10-29", senha: "demonstracao-123", arquivos });
  const dependencias = { db: t.db, auth, ia: null, arquivos, mailer: createLogMailer(() => {}), telas: "https://decreta.local", captura: { db: t.db, datajudKey: "" }, maxArquivoBytes: 5e6, enfileirar: async () => {}, log: () => {} };
  const app = createApp({ db: t.db, env, auth, rotas: createRotas(dependencias), log: () => {} });
  const r = await app.request("/api/auth/sign-in/email", { method: "POST", headers: { "content-type": "application/json", origin: env.WEB_ORIGIN }, body: JSON.stringify({ email: "teste@decreta.site", password: "demonstracao-123" }) });
  const cookie = r.headers.get("set-cookie")?.split(";")[0] ?? "";
  await app.request("/api/auth/organization/set-active", { method: "POST", headers: { "content-type": "application/json", cookie, origin: env.WEB_ORIGIN }, body: JSON.stringify({ organizationId }) });
  const get = async (path: string) => {
    const res = await app.request(`/api/app${path}`, { headers: { cookie, origin: env.WEB_ORIGIN } });
    if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
    return res.json() as Promise<any>;
  };
  const amostras: Record<string, unknown> = {};
  const guardar = async (nome: string, path: string) => (amostras[nome] = { path, corpo: await get(path) });
  await guardar("eu", "/eu");
  await guardar("hoje", "/hoje");
  await guardar("usoDaIa", "/ia/uso");
  await guardar("plano", "/plano");
  await guardar("whatsapp", "/whatsapp");
  const prazos = await get("/prazos?quando=abertos");
  amostras["prazos"] = { path: "/prazos?quando=abertos", corpo: prazos };
  const marina = prazos.itens.find((i: Item) => i.tipo === "Manifestação sobre laudo pericial" && i.processo.titulo.startsWith("Marina"));
  const alegacoes = prazos.itens.find((i: Item) => i.tipo === "Alegações finais" && i.processo.titulo.startsWith("Roberto"));
  await guardar("prazo", `/prazos/${marina.id}`);
  await guardar("prazoComPeca", `/prazos/${alegacoes.id}`);
  const pubs = await get("/publicacoes");
  amostras["publicacoes"] = { path: "/publicacoes", corpo: pubs };
  await guardar("saudeDaCaptura", "/publicacoes/saude");
  await guardar("publicacao", `/publicacoes/${pubs.itens[0].id}`);
  const pubMarina = pubs.itens.find((i: { partes: string }) => i.partes.startsWith("Marina"));
  await guardar("publicacaoMarina", `/publicacoes/${pubMarina.id}`);
  const processoId = pubMarina.processoId;
  await guardar("processos", "/processos");
  await guardar("processo", `/processos/${processoId}`);
  // Um número que não está no escritório: a consulta da demonstração responde com o exemplo inventado.
  await guardar("consultaCnj", `/processos/consulta?cnj=${encodeURIComponent(`5009876-${dvCnj("5009876", "2026", "8", "24", "0038")}.2026.8.24.0038`)}`);
  await guardar("consultaCnpj", `/consultas/cnpj/${documentoValido("740619280001")}`);
  await guardar("consultaCpf", `/consultas/cpf/${documentoValido("427315698")}`);
  await guardar("consultaCep", "/consultas/cep/89204000");
  await guardar("consultaOab", "/consultas/oab?numero=41233&uf=SC");
  await guardar("movimentacoes", `/processos/${processoId}/movimentacoes`);
  await guardar("pecasDoProcesso", `/processos/${processoId}/pecas`);
  await guardar("documentos", `/documentos?processo=${processoId}`);
  await guardar("radar", `/radar?processo=${processoId}`);
  await guardar("chat", `/ia/chat/${processoId}`);
  const clientes = await get("/clientes");
  amostras["clientes"] = { path: "/clientes", corpo: clientes };
  const marinaCliente = (await get("/clientes?busca=Marina%20Duarte")).itens[0];
  await guardar("cliente", `/clientes/${marinaCliente.id}`);
  await guardar("agenda", "/agenda");
  await guardar("negocios", "/negocios");
  await guardar("alvaras", "/alvaras");
  // O Financeiro: a visão geral, a do cliente e a do processo da Marina, a conta do alvará sacado da Ana Lúcia (êxito de 25%) e a cobrança do escritório.
  await guardar("financeiro", "/financeiro");
  await guardar("financeiroDoCliente", `/financeiro/clientes/${marinaCliente.id}`);
  await guardar("financeiroDoProcesso", `/financeiro/processos/${processoId}`);
  const sacado = (amostras["alvaras"] as { corpo: { etapas: { etapa: string; itens: { id: string }[] }[] } }).corpo.etapas.find((e) => e.etapa === "sacado")!.itens[0]!;
  await guardar("contaDoAlvara", `/financeiro/alvaras/${sacado.id}/conta`);
  await guardar("cobranca", "/financeiro/cobranca");
  await guardar("lembretes", "/financeiro/lembretes");
  await guardar("escritorio", "/escritorio");
  await guardar("equipe", "/equipe");
  await guardar("feriados", "/feriados");
  await guardar("registro", "/registro");
  await guardar("catalogo", "/pecas/catalogo");
  await guardar("preparar", `/pecas/preparar?prazo=${marina.id}`);
  await guardar("prepararComPeca", `/pecas/preparar?prazo=${alegacoes.id}`);
  const pecaId = (await get(`/prazos/${alegacoes.id}`)).pecas[0].id;
  await guardar("peca", `/pecas/${pecaId}`);
  await guardar("busca", "/busca?q=Marina");
  // A conta de cada prazo em aberto e de cada publicação com prazo: o que a data viva abre em qualquer tela.
  const contas = async (lista: { id: string }[], caminho: (id: string) => string) => Object.fromEntries(await Promise.all(lista.map(async (i) => [i.id, await get(caminho(i.id))])));
  amostras["contasDosPrazos"] = { path: "/prazos/contas?amostra", corpo: await contas(prazos.itens, (id) => `/prazos/${id}/conta`) };
  amostras["contasDasPublicacoes"] = { path: "/publicacoes/contas?amostra", corpo: await contas(pubs.itens.filter((i: { selo: { tipo: string } }) => i.selo.tipo === "prazo"), (id) => `/publicacoes/${id}/conta`) };
  const agenda = await get("/agenda");
  const aud = agenda.dias?.flatMap((d: { itens: { tipo: string; id: string }[] }) => d.itens).find((i: { tipo: string }) => i.tipo === "audiencia");
  if (aud) await guardar("audiencia", `/audiencias/${aud.id}`);

  /*
   * As telas da leitura da sentença, da conferência da pasta, dos modelos e do
   * retorno sobre a IA, com uma IA de mentira e dados inventados. Vêm depois das
   * amostras de cima, que ficam como estavam (a demonstração não muda).
   */
  const ia = iaFalsa();
  const deps = { db: t.db, ia, log: () => {} };
  const mandar = async (metodo: string, path: string, corpo?: unknown) => {
    const form = corpo instanceof FormData;
    const res = await app.request(`/api/app${path}`, {
      method: metodo,
      headers: { cookie, origin: env.WEB_ORIGIN, ...(form ? {} : { "content-type": "application/json" }) },
      body: form ? corpo : corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    if (!res.ok) throw new Error(`${metodo} ${path}: ${res.status} ${await res.text()}`);
    return res.json() as Promise<any>;
  };
  const enviar = (campos: Record<string, string>, nome: string, texto: string) => {
    const form = new FormData();
    form.set("arquivo", new File([texto], nome, { type: "text/plain" }));
    for (const [k, v] of Object.entries(campos)) form.set(k, v);
    return mandar("POST", "/documentos", form);
  };
  const processos = (await get("/processos")).itens as { id: string; titulo: string }[];
  const eduardo = processos.find((p) => p.titulo.startsWith("Eduardo Lima"))!;
  const sentenca = await mandar("POST", "/publicacoes", {
    processoId: eduardo.id,
    disponibilizadaEm: "2026-10-28",
    tipoComunicacao: "Intimação",
    tipoDocumento: "Sentença",
    texto:
      "Vistos. Eduardo Lima ajuizou ação contra Unimed Litoral pedindo a cobertura da cirurgia negada, o reembolso de R$ 18.400,00 e danos morais. A ré alegou exclusão contratual. Ante o exposto, JULGO PARCIALMENTE PROCEDENTES os pedidos para condenar a ré a custear a cirurgia e a reembolsar R$ 18.400,00, com correção pelo INPC desde o desembolso e juros de 1% ao mês desde a citação. Rejeito o pedido de danos morais. Custas e honorários de 10% do valor da condenação pela ré. Publique-se. Intimem-se.",
  });
  ia.respostas["sugerir-prazo"] = { trecho: "Ante o exposto, JULGO PARCIALMENTE PROCEDENTES os pedidos", geraPrazo: true, tipo: "Apelação", dias: 15, contagem: "uteis", fundamento: "art. 1.003, § 5º, CPC", audiencia: null, resumo: "Sentença parcialmente procedente: cirurgia e reembolso, sem danos morais.", assunto: "sentença", recusa: null };
  ia.respostas["ler-sentenca"] = {
    tipo: "sentenca",
    resultado: "parcialmente_procedente",
    resumo: "Ganhamos a cirurgia e o reembolso de R$ 18.400,00; perdemos os danos morais. Cabe apelação para pedir os danos morais.",
    pedidos: [
      { pedido: "Cobertura da cirurgia", decisao: "acolhido", detalhe: "A exclusão contratual não vale para o procedimento indicado pelo médico." },
      { pedido: "Reembolso de R$ 18.400,00", decisao: "acolhido", detalhe: "Com correção pelo INPC desde o desembolso e juros desde a citação." },
      { pedido: "Danos morais", decisao: "rejeitado", detalhe: "O juízo viu mero inadimplemento contratual." },
    ],
    valores: ["R$ 18.400,00, com correção pelo INPC desde o desembolso e juros de 1% ao mês desde a citação"],
    honorarios: "Ré paga custas e 10% do valor da condenação.",
    recurso: { cabivel: "Apelação", dias: 15, fundamento: "art. 1.003, § 5º, CPC" },
    recorrer: ["Danos morais: a negativa de cirurgia urgente vai além do inadimplemento (a sentença não enfrentou a urgência)."],
    manter: ["A cláusula de exclusão é abusiva diante da indicação médica."],
    recusa: null,
  };
  await sugerirPrazoDaPublicacao(deps, organizationId, sentenca.id);
  await lerSentencaDaPublicacao(deps, organizationId, sentenca.id, { forcar: true });
  await guardar("publicacaoSentenca", `/publicacoes/${sentenca.id}`);
  await mandar("POST", `/publicacoes/${sentenca.id}/resultado`, { tipo: "sentenca", resultado: "parcialmente_procedente", resumo: "Cirurgia e reembolso; sem danos morais." });
  amostras["publicacaoSentencaConfirmada"] = { path: `/publicacoes/${sentenca.id}?confirmada`, corpo: await get(`/publicacoes/${sentenca.id}`) };
  amostras["processoComResultado"] = { path: `/processos/${eduardo.id}`, corpo: await get(`/processos/${eduardo.id}`) };

  // Conferência da pasta: um negócio na triagem e a cliente Marina.
  // Um negócio na triagem com a pasta vazia (o José Antunes já vem conferido na demonstração).
  let negocio: { id: string; nome: string } | undefined;
  for (const n of (await get("/negocios")).itens.filter((n: { etapa: string }) => n.etapa === "triagem")) {
    if (!(await get(`/negocios/${n.id}/pasta`)).documentos.length) {
      negocio = n;
      break;
    }
  }
  if (!negocio) throw new Error("nenhum negócio na triagem com a pasta vazia");
  await enviar({ negocioId: negocio.id }, "procuracao.txt", `PROCURAÇÃO. Outorgante: ${negocio.nome}, CPF 000.000.000-00. Outorgados: os advogados do escritório. Poderes gerais para o foro. Joinville, 20/10/2026.`);
  await enviar({ negocioId: negocio.id }, "conta-de-luz.txt", `Celesc. Titular: ${negocio.nome}. Rua das Palmeiras, 120, Joinville/SC. Referência: 03/2026.`);
  ia.respostas["conferir-pasta"] = {
    itens: [
      { item: "procuracao", situacao: "certo", detalhe: "Assinada em 20/10/2026, com poderes gerais para o foro.", documento: "procuracao.txt" },
      { item: "comprovante_residencia", situacao: "atencao", detalhe: "Conta de março de 2026: tem mais de 90 dias. Peça uma recente.", documento: "conta-de-luz.txt" },
      { item: "documento_identidade", situacao: "falta", detalhe: "Não há documento com foto na pasta.", documento: null },
      { item: "cpf", situacao: "atencao", detalhe: "O CPF da procuração não confere com o cadastro.", documento: "procuracao.txt" },
      { item: "hipossuficiencia", situacao: "falta", detalhe: "Sem declaração. Precisa se for pedir justiça gratuita.", documento: null },
      { item: "contrato_honorarios", situacao: "falta", detalhe: "Sem contrato de honorários na pasta.", documento: null },
      { item: "litispendencia", situacao: "certo", detalhe: "Nenhum processo do escritório com a mesma pessoa e o mesmo assunto.", documento: null },
    ],
    outros: [],
    resumo: "Ainda não dá para protocolar: falta o documento com foto e o comprovante de residência está velho.",
    recusa: null,
  };
  await conferirPastaDe(deps, organizationId, { negocioId: negocio.id }, { timezone: "America/Sao_Paulo" });
  await guardar("pastaDoNegocio", `/negocios/${negocio.id}/pasta`);
  const marinaId = (amostras["cliente"] as { corpo: { id: string } }).corpo.id;
  await enviar({ clienteId: marinaId }, "rg-marina.txt", "Carteira de identidade. Nome: Marina Duarte. CPF 529.982.247-25. Expedida em 2019.");
  ia.respostas["conferir-pasta"] = {
    itens: [
      { item: "procuracao", situacao: "falta", detalhe: "A procuração do processo atual não está na pasta da cliente. Para um caso novo, precisa de outra.", documento: null },
      { item: "comprovante_residencia", situacao: "falta", detalhe: "Sem comprovante de residência na pasta.", documento: null },
      { item: "documento_identidade", situacao: "certo", detalhe: "Carteira de identidade legível, com o mesmo nome do cadastro.", documento: "rg-marina.txt" },
      { item: "cpf", situacao: "certo", detalhe: "O CPF da identidade confere com o cadastro.", documento: "rg-marina.txt" },
      { item: "hipossuficiencia", situacao: "falta", detalhe: "Sem declaração. Precisa se for pedir justiça gratuita.", documento: null },
      { item: "contrato_honorarios", situacao: "falta", detalhe: "Sem contrato de honorários na pasta.", documento: null },
      { item: "litispendencia", situacao: "atencao", detalhe: "Já há a ação contra a Seguradora Alfa. Confira se o caso novo não é o mesmo pedido.", documento: null },
    ],
    outros: ["A identidade foi expedida em 2019: vale, mas a foto pode estar antiga."],
    resumo: "Para um caso novo, faltam a procuração, o comprovante de residência e o contrato de honorários.",
    recusa: null,
  };
  await conferirPastaDe(deps, organizationId, { clienteId: marinaId }, { timezone: "America/Sao_Paulo" });
  amostras["clienteConferido"] = { path: `/clientes/${marinaId}?conferido`, corpo: await get(`/clientes/${marinaId}`) };

  // Banco de teses: a peça da demonstração vira modelo, mais um colado.
  await mandar("POST", "/modelos", { pecaId, tese: "Prova testemunhal confirma o uso habitual do imóvel", assunto: "Alegações finais" });
  const colado = await mandar("POST", "/modelos", {
    titulo: "Contestação · negativa de cobertura de plano de saúde",
    tipo: "contestacao",
    tese: "Exclusão contratual não vale contra indicação médica",
    assunto: "Plano de saúde",
    texto: "# Excelentíssimo Senhor Doutor Juiz de Direito\n\nFULANA DE TAL, já qualificada, vem apresentar CONTESTAÇÃO.\n\n## 1. Dos fatos\n\nA autora teve a cirurgia negada sob o argumento de exclusão contratual.\n\n## 2. Do direito\n\nA indicação médica prevalece sobre a cláusula de exclusão (Súmula 102 do TJSP, por analogia).\n\n## 3. Dos pedidos\n\nPede a improcedência.",
  });
  await guardar("modelos", "/modelos");
  await guardar("modelo", `/modelos/${colado.id}`);
  // A advogada completa o que a IA deixou em aberto e marca como revisada.
  const rascunho = (await get(`/pecas/${pecaId}`)).texto as string;
  await mandar("PUT", `/pecas/${pecaId}`, { texto: rascunho.replace(" [COMPLETAR: valor atualizado dos lucros cessantes]", " Os lucros cessantes somam R$ 18.400,00, atualizados até outubro de 2026.") });
  await mandar("PUT", `/pecas/${pecaId}`, { situacao: "revisada" });
  amostras["pecaRevisada"] = { path: `/pecas/${pecaId}?revisada`, corpo: await get(`/pecas/${pecaId}`) };

  // Retorno sobre a IA.
  const leitura = (await get(`/publicacoes/${sentenca.id}`)).sentenca;
  await mandar("POST", "/ia/retorno", { analiseId: leitura.id, util: true });
  const briefing = (amostras["prazo"] as { corpo: { briefing: { id: string } } }).corpo.briefing;
  await mandar("POST", "/ia/retorno", { analiseId: briefing.id, util: false, comentario: "Contou o prazo do laudo como se fosse corrido." });
  await mandar("POST", "/ia/retorno", { pecaId, util: false, comentario: "Citou o evento errado na seção 2." });
  await guardar("retornos", "/ia/retornos");

  /*
   * O Perguntar: conversas da Beatriz com a IA de mentira seguindo um roteiro.
   * As ferramentas consultam a demonstração de verdade; só o texto da IA é escrito aqui.
   */
  const comIa = createApp({ db: t.db, env, auth, rotas: createRotas({ ...dependencias, ia }), log: () => {} });
  const perguntar = async (corpo: Record<string, unknown>, roteiro: Passo[], titulo = "") => {
    // Uma conversa só: a resposta começa no Perguntar e, depois de ir ao acervo, segue na Jurisprudência (o mesmo roteiro).
    ia.respostas.perguntar = ia.respostas.jurisprudencia = roteiro;
    ia.titulo = titulo;
    const res = await comIa.request("/api/app/ia/perguntar", { method: "POST", headers: { cookie, origin: env.WEB_ORIGIN, "content-type": "application/json" }, body: JSON.stringify(corpo) });
    if (!res.ok) throw new Error(`perguntar: ${res.status} ${await res.text()}`);
    const eventos = (await res.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l) as { t: string; [k: string]: any });
    const erro = eventos.find((e) => e.t === "resultado" && e.erro);
    if (erro) throw new Error(`perguntar: a ferramenta falhou (${erro.erro})`);
    return { id: eventos[0]!.conversa.id as string, eventos };
  };
  /** Põe as mensagens da conversa nesses horários (as amostras são de 29/10, de manhã), em ordem. */
  const naHora = async (conversaId: string, ...horarios: string[]) => {
    const ms = await t.owner<{ id: string }[]>`select id from mensagens_ia where conversa_id = ${conversaId} order by created_at`;
    if (ms.length !== horarios.length) throw new Error(`naHora: ${ms.length} mensagens, ${horarios.length} horários`);
    for (const [i, m] of ms.entries()) await t.owner`update mensagens_ia set created_at = ${`${horarios[i]}-03:00`} where id = ${m.id}`;
    await t.owner`update conversas set created_at = ${`${horarios[0]}-03:00`}, updated_at = ${`${horarios.at(-1)}-03:00`} where id = ${conversaId}`;
  };
  const marinaProcesso = `/processos/${processoId}`;
  const marinaPrazo = `/prazos/${marina.id}`;
  const prazoDo = (tipo: string) => `/prazos/${prazos.itens.find((i: Item & { id: string }) => i.tipo === tipo).id}`;
  const audienciaDe = (parte: string) =>
    `/audiencias/${agenda.dias.flatMap((d: { itens: { tipo: string; id: string; processo?: { titulo: string } }[] }) => d.itens).find((i: { tipo: string; processo?: { titulo: string } }) => i.tipo === "audiencia" && i.processo?.titulo.startsWith(parte)).id}`;

  // Mais antiga primeiro: o histórico mostra a mais recente em cima.
  const honorarios = await perguntar(
    { texto: "Cabem honorários se o autor desiste antes da citação?", modo: "jurisprudencia" },
    [
      "Em regra, não. O art. 90 do CPC põe as despesas e os honorários a cargo de quem desistiu, mas a jurisprudência costuma exigir que o réu já tenha sido citado, ou tenha vindo aos autos com advogado, para haver condenação: antes disso ele não teve de se defender.\n\n### Quando cabem\n- O réu compareceu espontaneamente, com advogado, antes da citação.\n- Já houve contestação ou outra manifestação da defesa.\n\n### Termos para buscar\n- STJ: `desistência E \"antes da citação\" E honorários`\n- TJSC: `desistência E \"ausência de citação\" E \"honorários advocatícios\"`\n\nConfira cada decisão na fonte antes de levar para a peça.",
    ],
    "Honorários na desistência antes da citação",
  );
  // O acervo (em produção, os temas do STJ e o BNP): duas súmulas para a IA de mentira citar.
  await t.db.insert(acervoDocumentos).values([
    {
      chave: "sumula:STJ:608",
      fonte: "cnj_bnp",
      situacao: "Vigente",
      texto: "Aplica-se o Código de Defesa do Consumidor aos contratos de plano de saúde, salvo os administrados por entidades de autogestão.",
      url: "https://pangeabnp.pdpj.jus.br/precedentes?id=stj-sum-608",
      hash: "amostra",
      capturadoEm: new Date("2026-10-16T06:00:00-03:00"),
    },
    {
      chave: "sumula:STJ:302",
      fonte: "cnj_bnp",
      situacao: "Vigente",
      texto: "É abusiva a cláusula contratual de plano de saúde que limita no tempo a internação hospitalar do segurado.",
      url: "https://pangeabnp.pdpj.jus.br/precedentes?id=stj-sum-302",
      hash: "amostra",
      capturadoEm: new Date("2026-10-16T06:00:00-03:00"),
    },
  ]);
  ia.respostas["conferir-citacao"] = (pedido: string) =>
    pedido.includes("é de consumo")
      ? { veredito: "sim", justificativa: "O enunciado aplica o CDC aos planos de saúde." }
      : { veredito: "nao", justificativa: "O enunciado trata do limite de tempo da internação, não de dano moral pela negativa de cirurgia." };
  const juris = await perguntar(
    { texto: "Negativa de cirurgia pelo plano de saúde gera dano moral?", modo: "jurisprudencia" },
    [
      { ferramentas: [{ nome: "buscarJurisprudencia", entrada: { busca: "plano de saúde negativa cobertura cirurgia" } }] },
      {
        ferramentas: [
          {
            nome: "citar",
            entrada: { chave: "sumula:STJ:608", trecho: "Aplica-se o Código de Defesa do Consumidor aos contratos de plano de saúde", afirmacao: "A relação entre o beneficiário e o plano de saúde é de consumo." },
          },
          {
            nome: "citar",
            entrada: { chave: "sumula:STJ:302", trecho: "É abusiva a cláusula contratual de plano de saúde que limita no tempo a internação hospitalar do segurado", afirmacao: "A negativa de cirurgia pelo plano de saúde gera dano moral." },
          },
        ],
      },
      "Na maioria dos casos, sim, mas o acervo não traz precedente que diga isso com todas as letras. A relação com o plano é de consumo [1], o que ajuda a afastar a cláusula que restringe o tratamento indicado pelo médico. A outra súmula que achei trata do tempo de internação e não sustenta o dano moral pela negativa [2]: não use para isso.\n\n### Onde a tese ganha força\n- **Urgência ou emergência** documentada pelo médico.\n- Negativa baseada em cláusula que **restringe o tratamento indicado**, e não a doença coberta.\n- Demora que piorou o quadro ou obrigou a pagar do próprio bolso.\n\n### Termos para buscar\n- STJ: `\"recusa indevida\" E \"cobertura\" E \"dano moral\" E urgência`\n- TJSC: `\"plano de saúde\" E \"negativa de cirurgia\" E \"dano moral in re ipsa\"`\n\nConfira cada citação na fonte antes de levar para a peça.",
    ],
    "Negativa de cirurgia e dano moral",
  );
  const contagem = await perguntar(
    { texto: "Conta 15 dias úteis de uma intimação publicada hoje" },
    [{ ferramentas: [{ nome: "contarPrazo", entrada: { dias: 15, contagem: "uteis", publicadoEm: "2026-10-29" } }] }, "Vence em **23/11/2026**, uma segunda-feira. A contagem começa amanhã, 30/10, e pula Finados (02/11) e a Consciência Negra (20/11).\n\nSe o processo for de outra comarca, me diga qual: o calendário do tribunal pode ter outro feriado no meio."],
    "Contagem de 15 dias úteis",
  );
  const doProcesso = await perguntar(
    { texto: "Como está o processo da Marina?" },
    [
      { ferramentas: [{ nome: "buscarProcessos", entrada: { busca: "Marina" } }] },
      { ferramentas: [{ nome: "lerProcesso", entrada: { processoId } }] },
      `O [processo da Marina Duarte contra a Seguradora Alfa](${marinaProcesso}) está na fase de perícia, e a perícia foi boa para nós.\n\n- **Evento 87 (21/10):** o laudo confirmou o nexo e apontou incapacidade parcial permanente de 40%.\n- **Evento 88 (28/10):** o juízo intimou as partes para se manifestar sobre o laudo em 15 dias.\n- **Evento 89:** a ré pediu esclarecimentos ao perito, dizendo que não houve vistoria.\n\nO que pede ação agora é a [manifestação sobre o laudo](${marinaPrazo}), que vence em **23/11** (data ainda a confirmar). Vale concordar com o laudo e rebater o pedido da ré: a vistoria não era necessária para avaliar a incapacidade.`,
    ],
    "Processo da Marina Duarte",
  );
  await perguntar(
    { texto: "Me lembra de ligar para ela amanhã para explicar o laudo", conversaId: doProcesso.id },
    [{ ferramentas: [{ nome: "proporTarefa", entrada: { titulo: "Ligar para a Marina sobre o laudo", dia: "2026-10-30", detalhe: "Explicar o resultado da perícia (40% de incapacidade, nexo confirmado) e o pedido de esclarecimentos da ré.", processoId, clienteId: marinaId } }] }, "Deixei a tarefa pronta para amanhã, 30/10. Confira no cartão e crie."],
  );
  const semana = await perguntar(
    { texto: "Quais prazos vencem esta semana?" },
    [{ ferramentas: [{ nome: "buscarPrazos", entrada: { ate: "2026-11-01" } }] }, `Até domingo vencem 6 prazos, e um já passou: a [contestação trabalhista da Padaria Bom Grão](${prazoDo("Contestação trabalhista")}) venceu ontem, 28/10, com o Tiago. Vale confirmar com ele agora se foi protocolada.\n\nHoje vencem três, dois com você: as [alegações finais do Roberto Kühn](${prazoDo("Alegações finais")}) e a [réplica da Ana Lúcia Ferraz](${prazoDo("Réplica à contestação")}). A [procuração atualizada do Eduardo Lima](${prazoDo("Juntar procuração atualizada")}) está sem responsável e com a data a confirmar.\n\nAmanhã vencem os embargos do Hotel Mar Azul, com o Rafael, e as custas do recurso do Gilberto Weiss, com a Camila.`],
    "Prazos desta semana",
  );
  await perguntar(
    { texto: "E as audiências?", conversaId: semana.id },
    [{ ferramentas: [{ nome: "buscarAudiencias", entrada: { de: "2026-10-29", ate: "2026-11-01" } }] }, `Até domingo são duas, as duas hoje à tarde e nenhuma com você:\n\n- **14:30**, [conciliação do Carlos Henrique Prado](${audienciaDe("Carlos Henrique")}), por vídeo, com o Rafael.\n- **16:00**, [instrução do Antônio Reis](${audienciaDe("Antônio Reis")}), na Vara do Trabalho de Rio do Sul, com o Tiago.`],
  );
  await naHora(juris.id, "2026-10-28T17:10:05", "2026-10-28T17:10:31");
  await naHora(honorarios.id, "2026-10-23T11:05:40", "2026-10-23T11:06:02");
  await naHora(contagem.id, "2026-10-29T08:20:10", "2026-10-29T08:20:18");
  await naHora(doProcesso.id, "2026-10-29T08:41:02", "2026-10-29T08:41:24", "2026-10-29T08:43:40", "2026-10-29T08:43:47");
  await naHora(semana.id, "2026-10-29T09:12:00", "2026-10-29T09:12:19", "2026-10-29T09:14:03", "2026-10-29T09:14:11");
  await mandar("PATCH", `/ia/conversas/${semana.id}`, { fixada: true });
  await guardar("conversas", "/ia/conversas");
  for (const [nome, id] of [["conversaSemana", semana.id], ["conversaProcesso", doProcesso.id], ["conversaContagem", contagem.id], ["conversaJurisprudencia", juris.id]] as const) await guardar(nome, `/ia/conversas/${id}`);

  // Uma conversa nova, do jeito que chega à tela (uma linha por acontecimento), e como fica guardada.
  const nova = await perguntar({ texto: "Como está o meu dia?" }, [{ ferramentas: [{ nome: "panorama", entrada: {} }] }, "Hoje o escritório tem **3 prazos vencendo** e **1 já vencido**. Dos seus 16 prazos abertos, nenhum está atrasado.\n\nAinda hoje há **2 audiências**, e chegaram **8 publicações** que ninguém tratou. Vale olhar também os 8 prazos com data a confirmar e os 4 sem responsável."], "Resumo do dia");
  amostras["perguntarEventos"] = { path: "/ia/perguntar?eventos", corpo: nova.eventos };
  await naHora(nova.id, "2026-10-29T09:30:00", "2026-10-29T09:30:09");
  await guardar("conversaNova", `/ia/conversas/${nova.id}`);

  /*
   * A peça que prova o que diz, pelas rotas de verdade: a IA de mentira segue um
   * roteiro com trechos da demonstração, e a conferência é o código de verdade.
   * Vem por último para as amostras de cima ficarem como estavam.
   */
  await t.db.insert(acervoDocumentos).values([
    {
      chave: "sumula:STJ:474",
      fonte: "cnj_bnp",
      situacao: "Vigente",
      texto: "A indenização do seguro DPVAT, em caso de invalidez parcial do beneficiário, será paga de forma proporcional ao grau da invalidez.",
      url: "https://pangeabnp.pdpj.jus.br/precedentes?id=stj-sum-474",
      hash: "amostra",
      capturadoEm: new Date("2026-10-16T06:00:00-03:00"),
    },
    {
      chave: "sumula:STJ:573",
      fonte: "cnj_bnp",
      situacao: "Vigente",
      texto: "Nas ações de indenização decorrente de seguro DPVAT, a ciência inequívoca do caráter permanente da invalidez, para fins de contagem do prazo prescricional, depende de laudo médico.",
      url: "https://pangeabnp.pdpj.jus.br/precedentes?id=stj-sum-573",
      hash: "amostra",
      capturadoEm: new Date("2026-10-16T06:00:00-03:00"),
    },
  ]);
  const comIaEmJson = async (path: string, corpo: unknown) => {
    const res = await comIa.request(`/api/app${path}`, { method: "POST", headers: { cookie, origin: env.WEB_ORIGIN, "content-type": "application/json" }, body: JSON.stringify(corpo) });
    if (!res.ok) throw new Error(`POST ${path}: ${res.status} ${await res.text()}`);
    return res;
  };
  /** A referência que a fonte recebeu no pedido: "D2". */
  const referencia = (pedido: string, nome: string) => new RegExp(`Fonte (\\w+): ${nome}`).exec(pedido)?.[1] ?? null;
  const TRECHO_DO_LAUDO = "Incapacidade parcial e permanente, fixada em 40% segundo a tabela da Lei 6.194/74";
  const LAUDO = "Laudo pericial.docx";
  ia.respostas["estrategia-peca"] = (pedido: string) => ({
    teoria: "O laudo favorece a autora e a falta de vistoria não muda a avaliação médica.",
    teses: [
      { titulo: "O laudo é conclusivo sobre a incapacidade", fundamento: "O perito fixou o grau e o nexo pela avaliação médica.", evidencias: [{ fonte: referencia(pedido, LAUDO), trecho: TRECHO_DO_LAUDO }], falta: null },
      { titulo: "A vistoria não era necessária", fundamento: "A incapacidade se mede no corpo da autora, não no veículo.", evidencias: [{ fonte: referencia(pedido, LAUDO), trecho: "Não foi realizada vistoria no veículo, por não ser necessária à avaliação médica" }, { fonte: referencia(pedido, LAUDO), trecho: "O perito examinou o veículo e não achou dano" }], falta: null },
      { titulo: "Dano moral pela demora no sinistro", fundamento: "A demora da seguradora agravou o caso.", evidencias: [], falta: "prova da demora no atendimento do sinistro" },
    ],
    provas: [
      { descricao: "Laudo pericial", fonte: referencia(pedido, LAUDO) },
      { descricao: "Prontuário da autora", fonte: null },
    ],
    capitulos: [
      { titulo: "Do laudo", resumo: "O que o perito concluiu." },
      { titulo: "Do pedido de esclarecimentos", resumo: "Por que a vistoria não era necessária." },
      { titulo: "Dos pedidos", resumo: "A homologação do laudo." },
    ],
    perguntas: [{ pergunta: "A autora quer a complementação do valor já neste momento?", muda: "Entra o pedido de julgamento do valor; sem isso, a peça pede só a homologação do laudo." }],
    recusa: null,
  });
  amostras["estrategiaDaPeca"] = { path: "/pecas/estrategia?amostra", corpo: await (await comIaEmJson("/pecas/estrategia", { processoId, prazoId: marina.id, tipo: "manifestacao-laudo", instrucoes: "Concordar com o laudo e rebater o pedido da ré." })).json() };
  const FATO_CERTO = "O perito concluiu pelo nexo causal com o acidente de trânsito de 18/01/2026 (evento 87).";
  const FATO_COM_AVISO = "O laudo fixou a incapacidade em 45% (evento 87).";
  const FATO_SEM_FONTE = "A seguradora sempre tratou a autora com descaso durante o atendimento do sinistro.";
  ia.respostas["gerar-documento"] = [
    "# Excelentíssimo Senhor Doutor Juiz de Direito da 2ª Vara Cível da Comarca de Joinville",
    "**MARINA DUARTE**, já qualificada nos autos, vem manifestar-se sobre o laudo pericial.",
    "## 1. Dos fatos",
    FATO_CERTO,
    FATO_COM_AVISO,
    FATO_SEM_FONTE,
    "A intimação ocorreu em, o protocolo realizado na data de assegura a tempestividade.",
    "## 2. Do direito",
    "A indenização acompanha o grau da invalidez. [JURISPRUDÊNCIA: seguro invalidez parcial proporcional]",
    "## 3. Dos pedidos",
    "Requer a homologação do laudo, com o pagamento de R$ 77.000,00.",
    "[cidade], [data].",
    "Beatriz Souza, OAB/SC 41.233.",
  ].join("\n\n");
  const gerada = await comIaEmJson("/pecas", { processoId, prazoId: marina.id, tipo: "manifestacao-laudo", instrucoes: "Concordar com o laudo e rebater o pedido da ré." });
  await gerada.text();
  const pecaConferida = gerada.headers.get("x-peca-id")!;
  ia.respostas["ligar-fatos"] = (pedido: string) => ({
    fatos: [
      { afirmacao: FATO_CERTO, fonte: referencia(pedido, LAUDO), trecho: "há nexo causal entre o acidente de trânsito de 18/01/2026 e as lesões", falta: null },
      { afirmacao: FATO_COM_AVISO, fonte: referencia(pedido, LAUDO), trecho: TRECHO_DO_LAUDO, falta: null },
      { afirmacao: FATO_SEM_FONTE, fonte: null, trecho: null, falta: "prova do atendimento do sinistro" },
    ],
  });
  await comIaEmJson(`/pecas/${pecaConferida}/conferir-fatos`, {});
  await guardar("pecaConferida", `/pecas/${pecaConferida}`);
  ia.respostas["papel-do-julgado"] = {
    itens: [
      { chave: "sumula:STJ:474", papel: "enfrenta", porque: "Diz que a indenização é proporcional ao grau da invalidez.", trecho: "será paga de forma proporcional ao grau da invalidez" },
      { chave: "sumula:STJ:573", papel: "tangencia", porque: "Trata do prazo prescricional, não do valor.", trecho: "depende de laudo médico" },
    ],
  };
  amostras["julgadosDaTese"] = { path: `/pecas/${pecaConferida}/julgados/buscar?amostra`, corpo: await (await comIaEmJson(`/pecas/${pecaConferida}/julgados/buscar`, { tese: "seguro invalidez parcial proporcional" })).json() };
  amostras["julgadosSemResultado"] = { path: `/pecas/${pecaConferida}/julgados/buscar?vazia`, corpo: await (await comIaEmJson(`/pecas/${pecaConferida}/julgados/buscar`, { tese: "usucapião quilombola" })).json() };
  ia.respostas["ajustar-peca"] = { trocas: [{ de: "Requer a homologação do laudo, com o pagamento de R$ 77.000,00.", para: "Requer a homologação do laudo e o julgamento do valor da indenização." }, { de: "A seguradora sempre tratou a autora com descaso durante o atendimento do sinistro. [A COMPROVAR: prova do atendimento do sinistro]\n\n", para: "" }], resumo: "Tirei a frase sem prova e o valor que não está nos autos.", recusa: null };
  amostras["ajusteDaPeca"] = { path: `/pecas/${pecaConferida}/ajuste?amostra`, corpo: await (await comIaEmJson(`/pecas/${pecaConferida}/ajuste`, { pedido: "Tire o que não tem prova." })).json() };
  ia.respostas["conferir-citacao"] = { veredito: "sim", justificativa: "O enunciado diz que o valor acompanha o grau da invalidez." };
  await comIaEmJson(`/pecas/${pecaConferida}/julgados/inserir`, { tese: "seguro invalidez parcial proporcional", escolhidos: [{ chave: "sumula:STJ:474", trecho: "será paga de forma proporcional ao grau da invalidez" }] });
  amostras["pecaComJulgado"] = { path: `/pecas/${pecaConferida}?julgado`, corpo: await get(`/pecas/${pecaConferida}`) };

  mkdirSync(DESTINO, { recursive: true });
  for (const [nome, v] of Object.entries(amostras)) writeFileSync(`${DESTINO}${nome}.json`, `${JSON.stringify(v, null, 2)}\n`);
  console.log(`${Object.keys(amostras).length} amostras em ${DESTINO}`);
} finally {
  await t.drop();
}
