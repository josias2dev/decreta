/** A estratégia sem navegador: o que a tela pede em cada campo da tese. */
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { EstrategiaDaPeca } from "@decreta/core";
import { EstrategiaDaPecaEditor } from "../src/componentes/estrategia-da-peca.tsx";

const ESTRATEGIA: EstrategiaDaPeca = {
  teoria: "",
  teses: [{ id: "t-1", titulo: "Dano moral", fundamento: "", evidencias: [], falta: null }],
  provas: [],
  capitulos: [],
  perguntas: [],
};

describe("a tese na estratégia", () => {
  test("o fundamento é a questão jurídica em palavras, sem número de artigo", () => {
    const html = renderToStaticMarkup(<EstrategiaDaPecaEditor estrategia={ESTRATEGIA} partes={[]} aoMudar={() => {}} />);
    expect(html).toContain('aria-label="Questão jurídica da tese 1"');
    expect(html).toContain("sem número de artigo");
    expect(html).not.toContain("Por que ela vale neste caso");
  });
});
