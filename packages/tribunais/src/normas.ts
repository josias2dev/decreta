/**
 * Legislação federal pelo normas.leg.br (Congresso, licença CC BY 4.0): a norma
 * em JSON-LD, com o texto compilado por dispositivo ("…;13105!art927_par5") e
 * cada versão datada. Nem toda norma vem por dispositivo (a CLT e o CDC vêm só
 * com os dados); aí dá para dizer que a lei existe, não o que o artigo diz.
 * O portal avisa que o texto não tem valor legal oficial: o oficial é o DOU.
 */

export const NORMAS_URL = "https://normas.leg.br";

export interface DispositivoDaNorma {
  /** Como o normas.leg.br identifica: "art12_cpt", "art246_cpt_inc1". */
  id: string;
  /** O texto em vigor (a última versão), sem HTML. */
  texto: string;
  revogado: boolean;
  /** AAAA-MM-DD da versão em vigor. */
  desde: string | null;
  url: string;
}

export interface NormaDoNormasLeg {
  urn: string;
  /** "Lei nº 13.105 de 16/03/2015" */
  nome: string;
  /** "Código de Processo Civil (2015) (CPC)" */
  apelido: string | null;
  atualizadoEm: string | null;
  url: string;
  /** Se veio o texto por dispositivo. */
  porDispositivo: boolean;
  dispositivos: Map<string, DispositivoDaNorma>;
  /** Todas as versões datadas de cada dispositivo (vazio quando a norma não vem por dispositivo). */
  versoes: VersaoDoDispositivo[];
  /** O endereço do texto compilado em vigor (HTML), quando a fonte traz. */
  textoCompilado: string | null;
}

/** Uma versão de um dispositivo, pela chave da citação. */
export interface VersaoDoDispositivo {
  /** Como `extrairCitacoes` escreve na chave: "art1003_par6", "art246_inc1", "art48-A". */
  dispositivo: string;
  texto: string;
  revogado: boolean;
  /** AAAA-MM-DD em que esta versão passou a valer; `null` quando a fonte só traz a redação atual. */
  desde: string | null;
  /** AAAA-MM-DD do último dia em vigor; `null` enquanto vale. */
  ate: string | null;
  url: string;
}

export class ErroNormas extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ErroNormas";
  }
}

/** As normas que as citações chamam pela sigla (a mesma do extrator de citações). */
const URNS: Record<string, string> = {
  CF: "urn:lex:br:federal:constituicao:1988-10-05;1988",
  CPC: "urn:lex:br:federal:lei:2015-03-16;13105",
  CC: "urn:lex:br:federal:lei:2002-01-10;10406",
  CDC: "urn:lex:br:federal:lei:1990-09-11;8078",
  CTN: "urn:lex:br:federal:lei:1966-10-25;5172",
  CP: "urn:lex:br:federal:decreto.lei:1940-12-07;2848",
  CPP: "urn:lex:br:federal:decreto.lei:1941-10-03;3689",
  CLT: "urn:lex:br:federal:decreto.lei:1943-05-01;5452",
  LINDB: "urn:lex:br:federal:decreto.lei:1942-09-04;4657",
};

/** "CPC" → URN; "LEI-12527-2011" → "urn:lex:br:federal:lei:2011;12527" (o portal aceita sem o dia). */
export function urnDaNorma(sigla: string): string | null {
  const lei = /^LEI-(\d+)-(\d{4})$/.exec(sigla);
  if (lei) return `urn:lex:br:federal:lei:${lei[2]};${lei[1]}`;
  return URNS[sigla] ?? null;
}

interface No {
  legislationIdentifier?: unknown;
  "@id"?: unknown;
  name?: unknown;
  alternateName?: unknown;
  dateModified?: unknown;
  hasPart?: No | No[];
  workExample?: Versao | Versao[];
}
interface Versao {
  legislationType?: unknown;
  legislationDate?: unknown;
  text?: unknown;
}

const lista = <T>(v: T | T[] | undefined): T[] => (v == null ? [] : Array.isArray(v) ? v : [v]);
const semHtml = (t: string) => t.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

function emVigor(no: No, id: string): DispositivoDaNorma | null {
  // As versões em ordem de data; a última é a que vale hoje.
  const versoes = lista(no.workExample).filter((v) => typeof v.text === "string");
  const atual = versoes.sort((a, b) => String(a.legislationDate ?? "").localeCompare(String(b.legislationDate ?? ""))).at(-1);
  if (!atual) return null;
  const texto = semHtml(String(atual.text));
  return {
    id,
    texto,
    revogado: /Repeal/.test(String(atual.legislationType)) || /^\(revogad[oa]\)/i.test(texto),
    desde: typeof atual.legislationDate === "string" ? atual.legislationDate : null,
    url: typeof no["@id"] === "string" ? no["@id"] : `${NORMAS_URL}/?urn=${no.legislationIdentifier}`,
  };
}

/** A resposta do portal; `null` se a norma não existe (o portal devolve só a URN). */
export function lerNorma(json: unknown): NormaDoNormasLeg | null {
  const raiz = json as No | null;
  if (!raiz || typeof raiz.legislationIdentifier !== "string" || typeof raiz.name !== "string") return null;
  const dispositivos = new Map<string, DispositivoDaNorma>();
  const andar = (no: No) => {
    const urn = String(no.legislationIdentifier ?? "");
    // O incluído por lei posterior vem com o sufixo da lei: "art53_cpt_inc1_ali4,lei-13894-2019-10-29".
    const id = urn.includes("!") ? urn.split("!")[1]!.split(",")[0]! : null;
    const d = id ? emVigor(no, id) : null;
    if (id && d) dispositivos.set(id, d);
    for (const filho of lista(no.hasPart)) andar(filho);
  };
  andar(raiz);
  const apelido = lista(raiz.alternateName as string | string[] | undefined).find((n) => typeof n === "string" && !/^[A-Z]+-\d/.test(n)) ?? null;
  return {
    urn: raiz.legislationIdentifier,
    nome: raiz.name,
    apelido,
    atualizadoEm: typeof raiz.dateModified === "string" ? raiz.dateModified : null,
    url: `${NORMAS_URL}/?urn=${raiz.legislationIdentifier}`,
    porDispositivo: dispositivos.size > 0,
    dispositivos,
    versoes: versoesDaNorma(json),
    textoCompilado: textoCompilado(json),
  };
}

/**
 * O identificador do portal como a citação escreve: sem o sufixo da lei que incluiu
 * ("art53_cpt_inc1_ali4,lei-13894-2019-10-29"), sem o caput ("art246_cpt_inc1" → "art246_inc1")
 * e com a letra no lugar do número ("art48-1" → "art48-A", "art85_par6-1" → "art85_par6-A").
 */
export function chaveDoDispositivo(idDoPortal: string): string {
  return idDoPortal
    .split(",")[0]!
    .split("_")
    .filter((parte) => parte !== "cpt")
    .map((parte) => parte.replace(/-(\d+)$/, (_, n: string) => `-${String.fromCharCode(64 + Number(n))}`))
    .join("_");
}

interface VersaoComTipo extends Versao {
  temporalCoverage?: unknown;
}

/** Revogado como o leitor do texto em vigor (`emVigor`) sempre chamou: a suspensão da aplicação de um texto que continua não é revogação. */
const revogadoNoPortal = (tipo: string, texto: string) => /Repeal/.test(tipo) || /^\(revogad[oa]\)/i.test(texto);
/** A versão que tira o texto (revogação, supressão), para desempatar duas versões da mesma data; e o revogado do texto compilado. */
const ehRevogacao = (tipo: string, texto: string) => /Repeal|^Suppression/.test(tipo) || /^\((revogad|suprimid)[oa]s?\b/i.test(texto);

const diaAnterior = (dia: string) => new Date(Date.parse(`${dia}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/**
 * Todas as versões de cada artigo, parágrafo, inciso e alínea, com o início e o fim
 * da vigência. O texto de outra lei citado dentro de um artigo que a altera
 * ("art1060_cpt_alt1_art14") não é dispositivo desta norma e fica de fora.
 */
export function versoesDaNorma(json: unknown): VersaoDoDispositivo[] {
  const porChave = new Map<string, { v: VersaoComTipo; url: string }[]>();
  const andar = (no: No) => {
    const urn = String(no.legislationIdentifier ?? "");
    const id = urn.includes("!") ? urn.split("!")[1]! : "";
    if (/^art\d/.test(id) && !id.split(",")[0]!.split("_").some((p) => /^(alt|omi)\d/.test(p))) {
      const chave = chaveDoDispositivo(id);
      const url = typeof no["@id"] === "string" ? no["@id"] : `${NORMAS_URL}/?urn=${urn}`;
      const doDispositivo = porChave.get(chave) ?? [];
      for (const v of listaDe<VersaoComTipo>(no.workExample)) if (typeof v.text === "string") doDispositivo.push({ v, url });
      if (doDispositivo.length) porChave.set(chave, doDispositivo);
    }
    for (const filho of lista(no.hasPart)) andar(filho);
  };
  if (json && typeof json === "object") andar(json as No);

  const saida: VersaoDoDispositivo[] = [];
  for (const [dispositivo, brutas] of porChave) {
    const versoes = brutas
      .map(({ v, url }) => {
        const texto = semHtml(String(v.text));
        const tipo = String(v.legislationType ?? "");
        const fim = typeof v.temporalCoverage === "string" ? v.temporalCoverage.split("/")[1] || null : null;
        const versao = { dispositivo, texto, revogado: revogadoNoPortal(tipo, texto), desde: typeof v.legislationDate === "string" ? v.legislationDate : null, ate: fim, url };
        return { versao, semTexto: ehRevogacao(tipo, texto) };
      })
      .sort((a, b) => (a.versao.desde ?? "").localeCompare(b.versao.desde ?? ""));
    // Duas versões na mesma data (a medida provisória que caiu e a lei que a substituiu): vale a que tem texto, e entre iguais a última.
    const escolhidas: typeof versoes = [];
    for (const v of versoes) {
      const anterior = escolhidas.at(-1);
      if (anterior && anterior.versao.desde === v.versao.desde) {
        if (!v.semTexto || anterior.semTexto) escolhidas[escolhidas.length - 1] = v;
      } else escolhidas.push(v);
    }
    const unicas = escolhidas.map((e) => e.versao);
    unicas.forEach((v, i) => {
      const proxima = unicas[i + 1];
      if (!v.ate && proxima?.desde) v.ate = diaAnterior(proxima.desde);
    });
    saida.push(...unicas);
  }
  return saida;
}

const listaDe = <T>(v: unknown): T[] => (v == null ? [] : Array.isArray(v) ? (v as T[]) : [v as T]);

/** O texto compilado em vigor (HTML), pelo caminho público do portal. A CF traz também as traduções, que não servem. */
export function textoCompilado(json: unknown): string | null {
  const encoding = listaDe<{ version?: unknown; additionalType?: unknown; contentUrl?: unknown }>((json as { encoding?: unknown } | null)?.encoding);
  const atual = encoding.find((e) => e.version === "Current" && !/Traduzida/i.test(String(e.additionalType ?? "")) && typeof e.contentUrl === "string");
  return atual ? String(atual.contentUrl).replace("/api/binario/", "/api/public/binario/") : null;
}

export async function baixarTextoCompilado(url: string, opcoes: OpcoesNormas = {}): Promise<string> {
  const fetchImpl = opcoes.fetch ?? fetch;
  const res = await fetchImpl(url, { headers: { accept: "text/html" }, signal: AbortSignal.timeout(opcoes.timeout ?? 120_000) });
  if (!res.ok) throw new ErroNormas(`O normas.leg.br respondeu HTTP ${res.status} ao texto compilado`, res.status);
  return res.text();
}

export interface OpcoesDaSeparacao {
  /** O endereço da norma, que vai em cada dispositivo (o texto compilado não tem endereço por dispositivo). */
  url: string;
  /** O último artigo que a fonte tinha na conferência: menos que isso é texto cortado. */
  minimoDeArtigos: number;
}

export interface NormaSeparada {
  /** O número do último artigo. */
  artigos: number;
  dispositivos: VersaoDoDispositivo[];
}

const ENTIDADES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

function paragrafosDoHtml(html: string): string[] {
  const corpo = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<head[\s\S]*?<\/head>/gi, "")
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, "")
    .replace(/<img[^>]*>/gi, "");
  return corpo
    .split(/<\/p>|<\/h\d>|<br\s*\/?>/i)
    .map((p) =>
      p
        .replace(/<[^>]+>/g, "")
        .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
        .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
        .replace(/&(\w+);/g, (m, nome: string) => ENTIDADES[nome] ?? m)
        // Hífen invisível e espaço de largura zero (a CLT tem "­­­I - na admissão").
        .replace(/[­​-‍﻿]/g, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean);
}

// "Art. 1º", "Art. 10.", "Art. 1.003.", "Art. 54-A.", "Art. 7º-A.", "Art. 359-M-A." e "Art. l97." (o "l" no lugar do 1), como estão no CP.
const ARTIGO = /^Art\.?\s*([\dl][\dl.]*)\s*(?:º|°|o(?=[\s.\-–—]))?((?:\s*-\s*[A-Z]\b)*)\s*[.\-–—]?\s*/;
// "Arts. 22 a 24. (Revogados…)", "Arts. 52 a 58 (Revogados…)".
const ARTIGOS = /^Arts\.?\s*([\dl][\dl.]*)\s*[º°]?\s*(?:a|e|até)\s*([\dl][\dl.]*)\s*[º°]?\s*[.\-–—]?\s*/;
const PARAGRAFO = /^§\s*(\d+)\s*(?:º|°|o(?=[\s.\-–—]))?(?:\s*-\s*([A-Z])\b)?\s*[.\-–—]?\s*/;
const PARAGRAFO_UNICO = /^Par[áa]grafo\s+[úu]nico\s*[.\-–—:]?\s*/i;
const INCISO = /^([IVXLCDM]+)(?:\s*-\s*([A-Z]))?\s*[-–—]\s*/;
const ALINEA = /^([a-z])\)\s*/;
/**
 * O que continua o dispositivo anterior em outro parágrafo: a pena do tipo penal, os itens
 * numerados ("1)", "1ª Região –"), a frase partida (começa em minúscula), a linha de tabela
 * pontilhada e a fala que a lei transcreve (termina em ":", "?" ou "."). Títulos ("Dos Deveres…"),
 * rubricas do CP (sem ponto final), notas entre parênteses e o local e a data do fim ficam de fora.
 */
const CONTINUACAO = /^(Pena\s*[-–—:]|\d+(?:\.\d+)*\s*[.)–-]\s|\d+[ªº]\s|[a-zà-ÿ])|\.{5,}|[:?]$/;
const FALA = /^[A-ZÀ-Ý].*\.$/;
const NAO_CONTINUA = /^(D[oa]s?|Disposições?)\s|da Independência/;
const ABRE_CITACAO = /^["“]/;
const FECHA_CITACAO = /["”]\s*(?:\(NR\))?\s*[.;,]?\s*(?:\([^()]*\))?\s*$/;
const SO_REMISSAO = /^(?:\(Vide\b[^()]+\)\s*[.;]?\s*)+$/i;

const ROMANOS: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
const arabico = (romano: string) => [...romano].reduce((total, c, i, letras) => total + (ROMANOS[c]! < (ROMANOS[letras[i + 1] ?? ""] ?? 0) ? -ROMANOS[c]! : ROMANOS[c]!), 0);
const numero = (n: string) => Number(n.replace(/l/g, "1").replace(/\./g, ""));
const comLetra = (letra: string | undefined) => (letra ? `-${letra}` : "");

/**
 * Separa os artigos do texto compilado (HTML) em dispositivos, pela chave da citação.
 * O texto compilado traz só a redação atual: as versões saem sem data. Erro
 * (`ErroNormas`) quando a contagem de artigos não fecha: artigo pulado ou
 * repetido, menos artigos que o mínimo, citação que abre e não fecha. Aí a norma
 * fica de fora, em vez de entrar pela metade.
 */
export function separarArtigos(html: string, opcoes: OpcoesDaSeparacao): NormaSeparada {
  const incoerente = (motivo: string) => new ErroNormas(`Separação dos artigos incoerente: ${motivo}`);
  let dispositivos: VersaoDoDispositivo[] = [];
  const chaves = new Set<string>();
  let esperado = 1;
  let recomecou = false;
  let artigo: string | null = null;
  let paragrafo: string | null = null;
  let inciso: string | null = null;
  let atual: VersaoDoDispositivo | null = null;
  let citando = false;

  const concluir = () => {
    // Confira o texto completo: uma remissão pode ter continuação normativa.
    if (!atual || SO_REMISSAO.test(atual.texto)) return;
    if (chaves.has(atual.dispositivo)) throw incoerente(`o dispositivo ${atual.dispositivo} aparece duas vezes`);
    chaves.add(atual.dispositivo);
    dispositivos.push(atual);
  };
  const novo = (dispositivo: string, texto: string) => {
    concluir();
    atual = { dispositivo, texto, revogado: false, desde: null, ate: null, url: opcoes.url };
  };
  const juntar = (texto: string) => {
    if (atual) atual.texto = atual.texto ? `${atual.texto} ${texto}` : texto;
  };
  const conferirNumero = (n: number) => {
    if (n === esperado) return;
    // A norma que aprova um código em anexo (a CLT): os artigos do decreto vêm antes, e o código recomeça do 1.
    if (n === 1 && !recomecou && esperado - 1 <= 3) {
      concluir();
      recomecou = true;
      dispositivos = [];
      chaves.clear();
      atual = null;
      return;
    }
    throw incoerente(`veio o art. ${n} quando se esperava o art. ${esperado}`);
  };

  for (const p of paragrafosDoHtml(html)) {
    if (citando || (ABRE_CITACAO.test(p) && atual)) {
      citando = !FECHA_CITACAO.test(p);
      juntar(p);
      continue;
    }
    const varios = ARTIGOS.exec(p);
    if (varios) {
      const [de, ate] = [numero(varios[1]!), numero(varios[2]!)];
      if (!(ate > de)) throw incoerente(`intervalo de artigos sem sentido: ${p.slice(0, 40)}`);
      conferirNumero(de);
      const texto = p.slice(varios[0].length).trim();
      for (let n = de; n <= ate; n++) novo(`art${n}`, texto);
      esperado = ate + 1;
      [artigo, paragrafo, inciso] = [`art${ate}`, null, null];
      continue;
    }
    const art = ARTIGO.exec(p);
    if (art && /\d/.test(art[1]!)) {
      const n = numero(art[1]!);
      const letras = art[2]!.replace(/\s/g, "");
      if (letras) {
        if (n !== esperado - 1) throw incoerente(`o art. ${n}${letras} veio fora do lugar`);
      } else {
        conferirNumero(n);
        esperado = n + 1;
      }
      [artigo, paragrafo, inciso] = [`art${n}${letras}`, null, null];
      novo(artigo, p.slice(art[0].length).trim());
      continue;
    }
    if (!artigo) continue;
    const par = PARAGRAFO.exec(p) ?? PARAGRAFO_UNICO.exec(p);
    if (par) {
      paragrafo = par[1] ? `par${par[1]}${comLetra(par[2])}` : "par1u";
      inciso = null;
      novo(`${artigo}_${paragrafo}`, p.slice(par[0].length).trim());
      continue;
    }
    const inc = INCISO.exec(p);
    if (inc) {
      inciso = `${artigo}${paragrafo ? `_${paragrafo}` : ""}_inc${arabico(inc[1]!)}${comLetra(inc[2])}`;
      novo(inciso, p.slice(inc[0].length).trim());
      continue;
    }
    const ali = ALINEA.exec(p);
    if (ali) {
      const pai = inciso ?? `${artigo}${paragrafo ? `_${paragrafo}` : ""}`;
      novo(`${pai}_ali${ali[1]!.charCodeAt(0) - 96}`, p.slice(ali[0].length).trim());
      continue;
    }
    // Títulos, rubricas, local, data e assinaturas ficam de fora; só entra o que continua o dispositivo.
    if (((CONTINUACAO.test(p) || FALA.test(p)) && !NAO_CONTINUA.test(p)) || (atual && !(atual as VersaoDoDispositivo).texto)) juntar(p);
  }

  concluir();
  if (citando) throw incoerente("uma citação abre e não fecha");
  const artigos = esperado - 1;
  if (artigos < opcoes.minimoDeArtigos) throw incoerente(`${artigos} artigos, e a fonte tinha ${opcoes.minimoDeArtigos}`);
  return {
    artigos,
    dispositivos: dispositivos.filter((d) => d.texto).map((d) => ({ ...d, revogado: ehRevogacao("", d.texto) })),
  };
}

/**
 * O dispositivo como a citação escreve ("art12", "art246_inc1", "art927_par1u").
 * No portal, o texto do artigo fica no caput ("art12_cpt"), e o inciso do caput
 * passa por ele ("art246_cpt_inc1").
 */
export function acharDispositivo(norma: Pick<NormaDoNormasLeg, "dispositivos">, id: string): DispositivoDaNorma | null {
  const [artigo, segundo, ...resto] = id.split("_");
  const peloCaput = segundo && segundo !== "cpt" && !segundo.startsWith("par") ? [artigo, "cpt", segundo, ...resto].join("_") : null;
  for (const candidato of [id, peloCaput, `${id}_cpt`]) {
    const d = candidato ? norma.dispositivos.get(candidato) : undefined;
    if (d) return d;
  }
  return null;
}

export interface OpcoesNormas {
  fetch?: typeof fetch;
  timeout?: number;
}

export async function baixarNorma(urn: string, opcoes: OpcoesNormas = {}): Promise<NormaDoNormasLeg | null> {
  const fetchImpl = opcoes.fetch ?? fetch;
  const res = await fetchImpl(`${NORMAS_URL}/api/public/normas?urn=${encodeURIComponent(urn)}&tipo_documento=maior-detalhe`, {
    headers: { accept: "application/json" },
    // O CPC inteiro tem 4 MB.
    signal: AbortSignal.timeout(opcoes.timeout ?? 120_000),
  });
  if (!res.ok) throw new ErroNormas(`O normas.leg.br respondeu HTTP ${res.status}`, res.status);
  return lerNorma(await res.json().catch(() => null));
}
