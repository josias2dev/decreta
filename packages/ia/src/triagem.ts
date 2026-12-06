/**
 * A triagem do Perguntar (MP-5): antes de a IA responder, um modelo de decisão diz se a pergunta é do
 * escritório (prazos, processos, agenda, clientes) ou de jurisprudência em geral. A pessoa não escolhe modo.
 *
 * A resposta da triagem só vale com confiança alta. Abaixo dela, quando a pergunta pede os dois (a tese
 * aplicada a um caso do escritório), quando o modelo recusa ou falha, a pergunta vai para o assistente
 * completo, que tem as duas coisas e decide sozinho. A triagem só tira caminho; nunca põe a resposta num
 * caminho em que ela não caberia.
 */
import type { Ia, MetodoIa } from "./gateway.ts";

/** O caminho da resposta: só o escritório, só a jurisprudência, ou null (o assistente completo). */
export type Caminho = "escritorio" | "jurisprudencia";

/** Abaixo disto, a pergunta vai para o assistente completo. No teste em português (06/12/2026), nenhum erro do d1.3-ultra veio com 0,8 ou mais. */
export const CONFIANCA_DA_TRIAGEM = 0.8;

const METODO: MetodoIa = "triagem-perguntar";

const INSTRUCOES = "Mensagem de um advogado ao assistente do sistema do escritório de advocacia. Escolha o que a mensagem precisa para ser respondida.";

const OPCOES = {
  escritorio:
    "Só dados do escritório: prazos, publicações, processos e o que está nos autos, agenda, audiências, clientes, documentos, tarefas, alvarás, honorários, equipe, contagem de prazo. Não pede jurisprudência, tese, súmula ou precedente.",
  jurisprudencia:
    "Só jurisprudência ou tese jurídica em geral: súmulas, temas repetitivos, precedentes, o que os tribunais decidem sobre um assunto. Não fala de um processo, cliente ou prazo específico do escritório.",
  ambos: "Jurisprudência, tese ou precedente aplicada a um processo, cliente, peça ou prazo específico do escritório: precisa abrir o caso e pesquisar os precedentes.",
} as const;

/** Teto de cada mensagem que vai para a triagem: o começo basta para saber do que se trata. */
const TETO = 1_500;
const corte = (t: string) => (t.length > TETO ? `${t.slice(0, TETO)}…` : t);

/**
 * O caminho da pergunta, ou null para o assistente completo. `anterior`: a última resposta da conversa,
 * para a pergunta que continua o assunto ("e no caso dela?"). Nunca lança: a triagem falhar não pode
 * derrubar a resposta.
 */
export async function triarPergunta(ia: Ia, entrada: { texto: string; anterior?: string | null }, signal?: AbortSignal): Promise<Caminho | null> {
  if (!ia.decidir) return null;
  const estado = entrada.anterior?.trim() ? `Resposta anterior do assistente:\n${corte(entrada.anterior.trim())}\n\nMensagem nova:\n${corte(entrada.texto)}` : corte(entrada.texto);
  try {
    const d = await ia.decidir(METODO, { estado, pergunta: { id: "caminho", instrucoes: INSTRUCOES, opcoes: OPCOES } }, signal);
    const confianca = d.confianca ?? (d.escolha ? (d.probabilidades[d.escolha] ?? 0) : 0);
    if (confianca < CONFIANCA_DA_TRIAGEM) return null;
    return d.escolha === "escritorio" || d.escolha === "jurisprudencia" ? d.escolha : null;
  } catch {
    return null;
  }
}
