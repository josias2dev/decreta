/** O que a resposta do WhatsApp manda tocar ou clicar e que só existe na tela do Decreta. Sem banco. */
import { describe, expect, test } from "bun:test";
import { foraDoWhatsapp } from "../src/whatsapp/interface.ts";

describe("o que só existe na tela", () => {
  test("botão citado pelo nome que não vai junto, aba, menu, ícone e clique", () => {
    expect(foraDoWhatsapp('Abra o prazo e clique no botão "Gerar peça", na aba Peças.', ["Abrir no Decreta"])).toEqual(['"clique" (no WhatsApp a pessoa toca)', 'o botão "Gerar peça"', "a aba Peças"]);
    expect(foraDoWhatsapp("Vá no menu Financeiro e toque no ícone *Lápis*.", [])).toEqual(["o menu Financeiro", "o ícone Lápis"]);
    expect(foraDoWhatsapp("Toque no botão abaixo.", [])).toEqual(["um botão (nenhum vai junto desta resposta)"]);
  });

  test("com os rótulos de verdade do turno (o Abrir no Decreta sempre na lista): sem nome e sem aspas também pegam", () => {
    const soLink = ["Abrir no Decreta"];
    expect(foraDoWhatsapp("Toque no botão abaixo para gerar a peça.", soLink)).toEqual(["um botão (nenhum vai junto desta resposta)"]);
    expect(foraDoWhatsapp("Toque no botão Gerar peça, no prazo.", soLink)).toEqual(['o botão "Gerar"']);
    expect(foraDoWhatsapp("Toque no botão Marcar cumprido para dar baixa.", ["Abrir no Decreta", "Marcar cumprido"])).toEqual([]);
    expect(foraDoWhatsapp("Toque no botão Confirmar 17/12 abaixo.", ["Abrir no Decreta", "Confirmar 17/12", "Ajustar"])).toEqual([]);
  });

  test("o botão que vai junto pode ser citado, com ou sem acento e ponto", () => {
    expect(foraDoWhatsapp('Toque no botão "Marcar cumprido".', ["Marcar cumprido"])).toEqual([]);
    expect(foraDoWhatsapp("Toque no botão *criar tarefa* para guardar.", ["Criar tarefa"])).toEqual([]);
    expect(foraDoWhatsapp("Toque no botão abaixo para confirmar.", ["Confirmar 17/12"])).toEqual([]);
    expect(foraDoWhatsapp('Toque em "Abrir no Decreta".', ["Abrir no Decreta"])).toEqual([]);
  });

  test("texto comum não vira falso alarme", () => {
    expect(foraDoWhatsapp("O prazo vence 17/12. Veja o resumo abaixo.", [])).toEqual([]);
    expect(foraDoWhatsapp("A ré juntou o cartão de ponto e o cliente acaba de mandar o laudo.", [])).toEqual([]);
    expect(foraDoWhatsapp("O menu de opções do juízo foi publicado.", [])).toEqual([]);
    // Contar que alguém clicou não é mandar clicar.
    expect(foraDoWhatsapp("A cliente clicou no link e assinou a procuração.", [])).toEqual([]);
  });
});
