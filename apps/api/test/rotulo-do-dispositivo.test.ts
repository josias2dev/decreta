/**
 * A citação de lei pelo Perguntar confere o dispositivo pela mesma verificação de
 * sempre (revogado, redação recente, só a redação atual), passando o rótulo montado
 * pelo servidor pelo extrator de citações. Para isso, o rótulo tem de voltar à
 * mesma chave. Sem banco: é só texto.
 */
import { describe, expect, test } from "bun:test";
import { extrairCitacoes } from "@decreta/core";
import { rotuloDoDispositivo } from "../src/servicos/leis.ts";

describe("a chave do dispositivo vai ao rótulo e volta pelo extrator", () => {
  test.each([
    "dispositivo:CPC:art1003_par5",
    "dispositivo:CPC:art219",
    "dispositivo:CC:art927_par1u",
    "dispositivo:CF:art5_inc35",
    "dispositivo:LEI-9099-1995:art42",
    "dispositivo:LEI-12527-2011:art8_par3_inc3",
    "dispositivo:CLT:art477-A",
    "dispositivo:CDC:art6_inc8",
  ])("%s", (chave) => {
    expect(extrairCitacoes(rotuloDoDispositivo(chave)).map((c) => c.chave)).toEqual([chave]);
  });

  test("a alínea o extrator não lê: o rótulo não volta à mesma chave (a conferência sai como não verificada, nunca com o selo de outro dispositivo)", () => {
    expect(extrairCitacoes(rotuloDoDispositivo("dispositivo:CF:art5_inc28_ali1")).map((c) => c.chave)).not.toEqual(["dispositivo:CF:art5_inc28_ali1"]);
  });
});
