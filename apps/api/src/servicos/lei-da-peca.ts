/**
 * A peça pesquisa a lei antes de escrever: o servidor busca na base de leis os
 * dispositivos pertinentes e a IA recebe só esses ("Lei recuperada"). Depois de
 * escrever, o artigo citado fora da lista, dos autos e das instruções ganha a
 * marca [CONFERIR A LEI: ...] por código. Tudo local: nenhuma fonte externa é
 * chamada daqui, nem na demonstração.
 */
import { citacaoDaBaseLegal, extrairCitacoes, type EstrategiaDaPeca } from "@decreta/core";
import type { Database } from "@decreta/db";
import { citacoesDoCatalogo, type LeiParaIa, type ModeloParaIa, type TipoDePeca } from "@decreta/ia";
import { buscarNasLeis, dispositivoPelaChave, type DispositivoDaLei } from "./leis.ts";

/** Quantos dispositivos vão ao pedido, no máximo: com o teto do trecho, a lei não toma o lugar dos autos. */
export const MAXIMO_DE_LEIS = 12;
/** Quantos dispositivos cada busca por texto traz: uma por tese, outra pelo tipo e pelas instruções. */
const POR_BUSCA = 3;
/** Teses demais viram buscas demais: as primeiras bastam. */
const MAXIMO_DE_TESES = 6;

type Log = (msg: string, extra?: Record<string, unknown>) => void;

const chavesDeLei = (texto: string | null | undefined) => (texto ? extrairCitacoes(texto).filter((c) => c.tipo === "dispositivo").map((c) => c.chave) : []);

/**
 * Os dispositivos da base de leis para a peça, nesta ordem: os artigos do catálogo,
 * a base legal do prazo, os citados nas instruções e na estratégia (pela chave, se existem e estão em
 * vigor), os achados por texto em cada tese e no tipo com as instruções, e por
 * fim os citados nos modelos do escritório. Revogado não entra. A estratégia e os
 * modelos só trazem o que a base confirma: o número escrito lá não vira fonte.
 * Falhou a busca, a peça sai sem a lista.
 */
export async function leiParaPeca(
  db: Database,
  a: { tipo: TipoDePeca; instrucoes: string; estrategia?: EstrategiaDaPeca | null; modelos?: readonly ModeloParaIa[]; /** A base legal do prazo que a peça cumpre ("CPC, art. 1.009"). */ fundamentoDoPrazo?: string | null },
  log?: Log,
): Promise<LeiParaIa[]> {
  try {
    const e = a.estrategia;
    const doCatalogo = citacoesDoCatalogo(a.tipo.estrutura);
    const vistas = new Set<string>();
    const pelaChave = async (chaves: readonly string[]) => {
      const achados: (DispositivoDaLei | null)[] = [];
      for (const chave of chaves) {
        if (vistas.has(chave)) continue;
        vistas.add(chave);
        const d = await dispositivoPelaChave(db, chave);
        if (!d && doCatalogo.includes(chave)) log?.("artigo do catálogo de peças fora da base de leis", { chave, tipo: a.tipo.id });
        achados.push(d);
      }
      return achados;
    };
    const achados: (DispositivoDaLei | null)[] = await pelaChave([
      ...doCatalogo,
      ...chavesDeLei(a.fundamentoDoPrazo && citacaoDaBaseLegal(a.fundamentoDoPrazo)),
      ...chavesDeLei(a.instrucoes),
      ...(e?.perguntas ?? []).flatMap((q) => chavesDeLei(q.resposta)),
      ...(e?.teses ?? []).flatMap((t) => chavesDeLei(`${t.titulo}\n${t.fundamento}`)),
    ]);
    const buscas = [...(e?.teses ?? []).slice(0, MAXIMO_DE_TESES).map((t) => `${t.titulo} ${t.fundamento}`), `${a.tipo.nome} ${a.instrucoes}`];
    for (const termos of buscas) achados.push(...(await buscarNasLeis(db, { termos, limite: POR_BUSCA })));
    achados.push(...(await pelaChave([...new Set((a.modelos ?? []).flatMap((m) => chavesDeLei(m.texto)))].slice(0, MAXIMO_DE_LEIS))));
    const saida = new Map<string, LeiParaIa>();
    for (const d of achados) {
      if (!d || d.revogado || saida.has(d.chave)) continue;
      saida.set(d.chave, { chave: d.chave, rotulo: d.rotulo, texto: d.texto });
      if (saida.size >= MAXIMO_DE_LEIS) break;
    }
    return [...saida.values()];
  } catch (err) {
    log?.("a busca na base de leis falhou; a peça sai sem a lei recuperada", { error: err instanceof Error ? err.message : String(err) });
    return [];
  }
}
