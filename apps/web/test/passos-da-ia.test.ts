/** O que a IA consultou, sem navegador: as consultas seguidas da mesma ferramenta viram uma linha só. */
import { describe, expect, test } from "bun:test";
import { linhasDosPassos } from "../src/componentes/cartoes-ia.tsx";

type F = { tipo: "ferramenta"; id: string; nome: string; entrada: Record<string, unknown> | null; saida: unknown; erro?: string };
const f = (id: string, nome: string, saida: unknown, erro?: string): F => ({ tipo: "ferramenta", id, nome, entrada: {}, saida, ...(erro ? { erro } : {}) });
const lei = (id: string, total: number | undefined) => f(id, "buscarLei", total === undefined ? undefined : { total, itens: [] });
const citacao = (id: string, n: number | undefined) => f(id, "citar", n === undefined ? undefined : { n, selo: "verificada" });

describe("linhas do que a IA consultou", () => {
  test("seis buscas na lei e oito citações viram duas linhas, enquanto a resposta chega", () => {
    const passos = [lei("l1", 8), lei("l2", 8), lei("l3", 8), lei("l4", 4), lei("l5", 4), lei("l6", 4), ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => citacao(`c${n}`, n <= 3 ? n : undefined))];
    const linhas = linhasDosPassos(passos, true);
    expect(linhas.map((l) => [l.rotulo, l.lendo])).toEqual([
      ["Lei · 6 buscas", false],
      ["Conferindo 8 citações…", true],
    ]);
  });

  test("terminada a resposta, a linha diz quantas citações foram conferidas e quantas não deram certo", () => {
    const passos = [citacao("c1", 1), citacao("c2", 2), f("c3", "citar", undefined, "A chave não veio da busca.")];
    expect(linhasDosPassos(passos, false).map((l) => [l.rotulo, l.falhou])).toEqual([["3 citações conferidas · 1 não deu certo", false]]);
  });

  test("consulta sozinha fica como hoje; busca e citação intercaladas juntam por ferramenta, na ordem em que apareceram", () => {
    expect(linhasDosPassos([lei("l1", 0), citacao("c1", 1)], false).map((l) => l.rotulo)).toEqual(["Nada na lei", "Citação [1] · verificada"]);
    const intercaladas = [lei("l1", 8), citacao("c1", 1), lei("l2", 5), citacao("c2", 2)];
    expect(linhasDosPassos(intercaladas, false).map((l) => l.rotulo)).toEqual(["Lei · 2 buscas", "2 citações conferidas"]);
  });

  test("outra ferramenta repetida diz quantas vezes consultou", () => {
    const passos = [f("p1", "buscarPrazos", { total: 2, itens: [] }), f("p2", "buscarPrazos", { total: 3, itens: [] })];
    expect(linhasDosPassos(passos, false).map((l) => l.rotulo)).toEqual(["3 prazos · 2 consultas"]);
    expect(linhasDosPassos([f("p1", "buscarPrazos", undefined), f("p2", "buscarPrazos", undefined)], true).map((l) => l.rotulo)).toEqual(["Buscando prazos… (2 consultas)"]);
  });

  test("o grupo em que tudo deu errado aparece como erro", () => {
    const passos = [lei("l1", undefined), lei("l2", undefined)].map((p) => ({ ...p, erro: "A busca caiu." }));
    expect(linhasDosPassos(passos, false).map((l) => [l.rotulo, l.falhou])).toEqual([["Buscando na lei: 2 consultas não deram certo", true]]);
  });
});
