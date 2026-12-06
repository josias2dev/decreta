/**
 * No WhatsApp não existe a tela do Decreta: não há abas, menus, ícones nem os botões de lá, e a pessoa
 * toca, não clica. O agente nasceu do Perguntar da tela e às vezes manda "clique no botão Gerar peça".
 * Como a trava das datas, isto é conferido no código depois que a IA escreve: a resposta só pode citar
 * um botão que vai junto dela (o da proposta, o da lista, os do prazo a confirmar, o "Abrir no Decreta").
 */

const normalizar = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[.:,;!?]+$/, "")
    .trim();

/** "clique no", "clicar em", "clica aqui": a instrução de clicar, copiada da tela (o "clicou no link" contado não conta). */
const CLIQUE = /\b(?:clique|cliquem|clicar|clica)\s+(?:em|no|na|nos|nas|aqui|ali|abaixo|acima)\b/i;

/** "botão" (ou "botões") e o que vem depois dele. */
const BOTAO = /(?<![\p{L}\p{N}])bot(?:ão|ao|ões|oes)(?:\s+(?:de|do|da))?\s*/giu;

/** O nome entre aspas ou asteriscos: o botão "Gerar peça", o botão *Gerar peça*, o botão “Gerar peça”. */
const NOME_MARCADO = /^(?:"([^"\n]{1,40})"|“([^”\n]{1,40})”|\*([^*\n]{1,40})\*)/u;

/** O nome sem marca, começando em maiúscula: o botão Gerar peça. */
const NOME_SOLTO = /^(\p{Lu}[\p{L}\p{N}]*)/u;

/** Elementos que só existem na tela: a aba Peças, o menu Financeiro, o ícone de lápis. */
const DA_TELA = /(?<![\p{L}\p{N}])(aba|abas|menu|ícone|icone)\s+(?:de\s+|do\s+|da\s+)?(?:"([^"\n]{1,40})"|“([^”\n]{1,40})”|\*([^*\n]{1,40})\*|(\p{Lu}[\p{L}\p{N}]*))/gu;

/** O "Abrir no Decreta" sai quando a resposta tem o link: não é um botão de ação. */
const DE_LINK = "abrir no decreta";

/**
 * O que a resposta manda tocar ou clicar e que não vai junto dela no WhatsApp. `rotulos`: os títulos dos
 * botões que saem com esta resposta. Vazio: a resposta pode sair.
 */
export function foraDoWhatsapp(resposta: string, rotulos: readonly string[]): string[] {
  const vao = rotulos.map(normalizar);
  const deAcao = vao.filter((r) => r !== DE_LINK);
  const achados: string[] = [];
  if (CLIQUE.test(resposta)) achados.push('"clique" (no WhatsApp a pessoa toca)');
  let semNome = false;
  for (const m of resposta.matchAll(BOTAO)) {
    const depois = resposta.slice(m.index! + m[0].length);
    const marcado = NOME_MARCADO.exec(depois);
    if (marcado) {
      const nome = (marcado[1] ?? marcado[2] ?? marcado[3])!.trim();
      if (!vao.includes(normalizar(nome))) achados.push(`o botão "${nome}"`);
      continue;
    }
    // Sem marca: vale se começa por um botão que vai junto ("o botão Marcar cumprido para dar baixa").
    const seguinte = normalizar(depois.slice(0, 60));
    if (vao.some((r) => seguinte.startsWith(r))) continue;
    const solto = NOME_SOLTO.exec(depois);
    if (solto) achados.push(`o botão "${solto[1]}"`);
    else semNome = true;
  }
  // "Toque no botão abaixo" sem nenhum botão de ação indo junto.
  if (semNome && !deAcao.length) achados.push("um botão (nenhum vai junto desta resposta)");
  for (const m of resposta.matchAll(DA_TELA)) {
    const tipo = m[1]!.toLowerCase().replace("icone", "ícone");
    const nome = (m[2] ?? m[3] ?? m[4] ?? m[5])!.trim();
    achados.push(`${tipo.startsWith("aba") ? "a aba" : `o ${tipo}`} ${nome}`);
  }
  return [...new Set(achados)];
}
