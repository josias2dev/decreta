/**
 * As leis guardadas no acervo, dispositivo por dispositivo: a busca por texto e o
 * dispositivo pela chave da citação, na versão em vigor numa data. O rótulo
 * ("art. 1.003, § 6º, do CPC") é montado aqui, a partir da chave: quem cita lei
 * pela chave não digita o número do artigo. Tudo local: nenhuma fonte externa é
 * chamada daqui, nem na demonstração.
 */
import { hojeEm, type Rito } from "@decreta/core";
import { acervoDispositivos, type Database } from "@decreta/db";
import { and, asc, desc, eq, isNull, lte, or, sql, gte } from "drizzle-orm";
import { consultaDeTexto } from "./modelos.ts";

/** Quantos dispositivos a busca devolve sem pedir. */
const LIMITE = 8;
const FONTE = "normas.leg.br (Congresso Nacional)";

export interface DispositivoDaLei {
  /** "dispositivo:CPC:art1003_par6" */
  chave: string;
  /** "art. 1.003, § 6º, do CPC" */
  rotulo: string;
  texto: string;
  revogado: boolean;
  vigencia: {
    /** AAAA-MM-DD; vazio quando a fonte só traz a redação atual. */
    desde: string | null;
    /** AAAA-MM-DD do último dia; vazio enquanto vale. */
    ate: string | null;
    /** A fonte só traz a redação atual: a versão de uma data passada não está garantida. */
    soRedacaoAtual: boolean;
  };
  fonte: { nome: string; url: string; capturadoEm: string };
}

/** O que a busca lê de cada dispositivo. É a mesma expressão do índice `acervo_dispositivos_busca_idx`. */
const vetorDasLeis = sql`to_tsvector('portuguese', ${acervoDispositivos.texto})`;

const emVigorEm = (dia: string) =>
  and(or(isNull(acervoDispositivos.vigenteDesde), lte(acervoDispositivos.vigenteDesde, dia)), or(isNull(acervoDispositivos.vigenteAte), gte(acervoDispositivos.vigenteAte, dia)));

/**
 * Os dispositivos em vigor hoje que mais têm as palavras da busca (qualquer uma
 * conta; os que têm mais vêm antes). Os revogados vão para o fim.
 */
export async function buscarNasLeis(db: Database, filtro: { termos: string; sigla?: string; limite?: number }): Promise<DispositivoDaLei[]> {
  const q = consultaDeTexto(filtro.termos);
  if (!q) return [];
  const consulta = sql`to_tsquery('portuguese', ${q})`;
  const hoje = hojeEm();
  const linhas = await db
    .select()
    .from(acervoDispositivos)
    .where(
      and(
        sql`${vetorDasLeis} @@ ${consulta}`,
        isNull(acervoDispositivos.vigenteAte),
        or(isNull(acervoDispositivos.vigenteDesde), lte(acervoDispositivos.vigenteDesde, hoje)),
        filtro.sigla ? eq(acervoDispositivos.sigla, filtro.sigla) : undefined,
      ),
    )
    .orderBy(asc(acervoDispositivos.revogado), desc(sql`ts_rank(${vetorDasLeis}, ${consulta})`), asc(acervoDispositivos.chave))
    .limit(filtro.limite ?? LIMITE);
  return linhas.map(dispositivoDaLei);
}

/** A busca do Perguntar (`buscarLei`): os dispositivos em vigor, com a chave que a IA usa para citar. */
export async function buscarLeisNaIa(db: Database, f: { busca: string; lei?: string; limite?: number }): Promise<{ total: number; itens: DispositivoDaLei[] }> {
  const itens = await buscarNasLeis(db, { termos: f.busca, sigla: f.lei, limite: f.limite });
  return { total: itens.length, itens };
}

/** Onde a base legal de cada rito procura, nesta ordem: o CPC vale de forma supletiva no trabalho e no juizado. */
const LEIS_DO_RITO: Record<Rito, readonly string[]> = { cpc: ["CPC"], clt: ["CLT", "CPC"], jec: ["LEI-9099-1995", "CPC"] };
/** Quantos dispositivos de cada lei do rito vão à IA da base legal. */
const CANDIDATOS_POR_LEI = 4;

/** Os dispositivos em vigor que podem ser a base legal do ato, nas leis do rito. A IA escolhe entre eles; sem nenhum, ela nem é chamada. */
export async function candidatosABaseLegal(db: Database, tipo: string, rito: Rito): Promise<DispositivoDaLei[]> {
  const saida: DispositivoDaLei[] = [];
  for (const sigla of LEIS_DO_RITO[rito]) saida.push(...(await buscarNasLeis(db, { termos: tipo, sigla, limite: CANDIDATOS_POR_LEI })).filter((d) => !d.revogado));
  return saida;
}

/**
 * O dispositivo pela chave da citação, na versão em vigor na data (padrão: hoje).
 * `null` se não está guardado ou se não havia versão na data. Na lei que só tem a
 * redação atual, vale a que o Decreta tinha guardada na data, com `soRedacaoAtual`.
 */
export async function dispositivoPelaChave(db: Database, chave: string, data: string = hojeEm()): Promise<DispositivoDaLei | null> {
  const [d] = await db
    .select()
    .from(acervoDispositivos)
    .where(and(eq(acervoDispositivos.chave, chave), emVigorEm(data)))
    // A redação atual encerrada (texto compilado) vem antes da que veio depois dela.
    .orderBy(sql`${acervoDispositivos.vigenteAte} asc nulls last`, desc(acervoDispositivos.vigenteDesde))
    .limit(1);
  return d ? dispositivoDaLei(d) : null;
}

function dispositivoDaLei(d: typeof acervoDispositivos.$inferSelect): DispositivoDaLei {
  return {
    chave: d.chave,
    rotulo: rotuloDoDispositivo(d.chave),
    texto: d.texto,
    revogado: d.revogado,
    vigencia: { desde: d.vigenteDesde, ate: d.vigenteAte, soRedacaoAtual: d.soRedacaoAtual },
    fonte: { nome: FONTE, url: d.url, capturadoEm: d.capturadoEm.toISOString() },
  };
}

const ROMANOS: [number, string][] = [
  [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
];
const romano = (n: number) => ROMANOS.reduce((s, [valor, letras]) => {
  while (n >= valor) {
    s += letras;
    n -= valor;
  }
  return s;
}, "");
/** "1º" a "9º", e "10" em diante sem o ordinal, com o ponto do milhar: "1.003". */
const ordinal = (n: number) => (n < 10 ? `${n}º` : n.toLocaleString("pt-BR"));

/** As normas no feminino: "da CF", "da CLT", "da Lei nº 9.099/1995". */
const FEMININAS = new Set(["CF", "CLT", "LINDB"]);

function nomeDaNorma(sigla: string): string {
  const lei = /^LEI-(\d+)-(\d{4})$/.exec(sigla);
  if (lei) return `da Lei nº ${Number(lei[1]).toLocaleString("pt-BR")}/${lei[2]}`;
  return `${FEMININAS.has(sigla) ? "da" : "do"} ${sigla}`;
}

/**
 * O rótulo da citação pela chave, como se escreve numa peça:
 * "dispositivo:CPC:art1003_par6" → "art. 1.003, § 6º, do CPC";
 * "dispositivo:CDC:art14" → "art. 14 do CDC".
 */
export function rotuloDoDispositivo(chave: string): string {
  const [, sigla = "", dispositivo = ""] = chave.split(":");
  const [artigo = "", ...partes] = dispositivo.split("_");
  const art = /^art(\d+)((?:-[A-Z])*)$/.exec(artigo);
  const inicio = art ? `art. ${ordinal(Number(art[1]))}${art[2]}` : artigo;
  const resto = partes.map((parte) => {
    if (parte === "par1u") return "parágrafo único";
    const m = /^(par|inc|ali)(\d+)((?:-[A-Z])*)$/.exec(parte);
    if (!m) return parte;
    const n = Number(m[2]);
    if (m[1] === "par") return `§ ${ordinal(n)}${m[3]}`;
    if (m[1] === "inc") return `${romano(n)}${m[3]}`;
    return String.fromCharCode(96 + n);
  });
  return resto.length ? `${[inicio, ...resto].join(", ")}, ${nomeDaNorma(sigla)}` : `${inicio} ${nomeDaNorma(sigla)}`;
}
