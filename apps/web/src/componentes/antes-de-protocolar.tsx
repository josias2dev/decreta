/**
 * "Antes de protocolar": o que a checagem por código achou na peça, junto do que
 * a conferência dos fatos, dos julgados e a auditoria assistida dos fundamentos
 * deixaram em aberto. Clicar leva ao ponto do texto. Não bloqueia o download:
 * avisa. A revisão, sim, pede a confirmação de cada citação não verificada.
 */
import { checarPeca, marcasDeFundamento, type FundamentoDaPeca, type ParteDoCadastro } from "@decreta/core";
import { BadgeCheck, BookMarked, CircleHelp, Landmark, Link2Off, Scale, TextCursorInput, TriangleAlert, type LucideIcon } from "lucide-react";
import { Dialogo } from "@/componentes/dialogo";
import { Botao, Painel } from "@/componentes/ui";
import { diaCurto, diaDoInstante, hora } from "@/lib/formato";
import type { Peca } from "@/lib/tipos";

/** A auditoria assistida dos fundamentos, como o GET da peça devolve. */
export interface FundamentosNaTela {
  atual: boolean;
  semLigacao: "cliente_sem_ia" | "ia_desligada" | "ia_falhou" | null;
  fundamentos: FundamentoDaPeca[];
}

/** Uma citação "não verificada" do texto atual e quem a confirmou. */
export interface CitacaoAConfirmar {
  chave: string;
  trecho: string;
  motivo: string;
  confirmacao: { por: { apelido: string; oab: string | null } | null; em: string } | null;
}

/** O estado "conferida", derivado pelo servidor. */
export interface EstadoConferida {
  conferida: boolean;
  faltam: string[];
}

/** A peça com o que a fase 6 acrescentou ao GET. Opcional: as amostras antigas não têm. */
export type PecaComConferencia = Peca & { fundamentos?: FundamentosNaTela | null; conferida?: EstadoConferida; aConfirmar?: CitacaoAConfirmar[] };

export type TipoNaLista = "falta" | "frase" | "marca" | "fato" | "julgado" | "parte" | "conferencia" | "fundamento";

export interface PontoNaLista {
  chave: string;
  tipo: TipoNaLista;
  mensagem: string;
  /** Onde está no texto; nulo no que vale para a peça inteira. */
  inicio: number | null;
  fim: number | null;
}

const ICONES: Record<TipoNaLista, LucideIcon> = {
  falta: TextCursorInput,
  frase: TriangleAlert,
  marca: TriangleAlert,
  fato: CircleHelp,
  julgado: Scale,
  parte: BookMarked,
  conferencia: Link2Off,
  fundamento: Landmark,
};

const TIPO_DO_PONTO = { completar: "falta", colchete: "falta", campo_vazio: "falta", jurisprudencia: "julgado", a_comprovar: "fato", frase_quebrada: "frase", marca_interna: "marca", forca_sem_citacao: "julgado", qualificacao: "parte", artigo_nao_verificado: "julgado", lei_sem_fonte: "julgado", fundamento_sem_fonte: "fundamento" } as const;

/** Tudo que está em aberto, na ordem do texto. O que vale para a peça inteira vem primeiro. */
export function pontosAntesDeProtocolar(texto: string, partes: readonly ParteDoCadastro[], peca: PecaComConferencia | undefined, demonstracao = false): PontoNaLista[] {
  if (!texto.trim()) return [];
  // Só a verificação do texto salvo conta: a que caducou não diz nada do texto de agora.
  const citacoes = peca?.verificacao?.atual ? peca.verificacao.citacoes : undefined;
  const pontos: PontoNaLista[] = checarPeca(texto, { partes, citacoes, demonstracao })
    // O aviso do julgado fora do acervo, abaixo, diz mais que a marca.
    .filter((p) => !(p.tipo === "a_comprovar" && p.trecho.includes("julgado fora do acervo") && peca?.conferencia?.atual))
    .map((p) => ({ chave: `${p.tipo}-${p.inicio}`, tipo: TIPO_DO_PONTO[p.tipo], mensagem: p.mensagem, inicio: p.inicio, fim: p.fim }));
  const emTexto = (t: string) => {
    const i = texto.indexOf(t);
    return i < 0 ? { inicio: null, fim: null } : { inicio: i, fim: i + t.length };
  };
  const c = peca?.conferencia;
  if (c?.atual) {
    for (const f of c.fatos) if (f.situacao === "com_aviso" && f.motivo) pontos.push({ chave: `fato-${f.afirmacao}`, tipo: "fato", mensagem: f.motivo, ...emTexto(f.afirmacao) });
    for (const a of c.avisos) pontos.push({ chave: `aviso-${a.tipo}-${a.trecho}`, tipo: a.tipo === "julgado" ? "julgado" : "fato", mensagem: a.mensagem, ...emTexto(a.trecho) });
  }
  if (peca) {
    if (!c) pontos.push({ chave: "sem-conferencia", tipo: "conferencia", mensagem: "Os fatos ainda não foram conferidos nos autos.", inicio: null, fim: null });
    else if (!c.atual) pontos.push({ chave: "conferencia-velha", tipo: "conferencia", mensagem: "O texto mudou depois da conferência dos fatos. Confira de novo.", inicio: null, fim: null });
    else if (c.semLigacao === "ia_falhou") pontos.push({ chave: "ia-falhou", tipo: "conferencia", mensagem: "A IA não ligou os fatos aos trechos: só datas, valores e eventos foram conferidos.", inicio: null, fim: null });
    for (const j of peca.julgados) {
      if (!texto.includes(j.citacao)) continue;
      if (j.selo !== "verificada") pontos.push({ chave: `julgado-${j.chave}`, tipo: "julgado", mensagem: `${j.rotulo}: ${j.motivo}`, ...emTexto(j.citacao) });
      if (j.avisoDeForca) pontos.push({ chave: `forca-${j.chave}`, tipo: "julgado", mensagem: j.avisoDeForca, ...emTexto(j.afirmacao) });
    }
  }
  // A marca da auditoria dos fundamentos. Se a checagem por código já apontar o mesmo ponto, fica a dela.
  for (const m of marcasDeFundamento(texto)) {
    if (pontos.some((p) => p.inicio === m.inicio)) continue;
    const mensagem = m.resumo ? `Fundamento a conferir: ${m.resumo}. Nenhuma lei ou julgado da base sustenta esta afirmação.` : "Fundamento a conferir: nenhuma lei ou julgado da base sustenta esta afirmação.";
    pontos.push({ chave: `fundamento-${m.inicio}`, tipo: "fundamento", mensagem, inicio: m.inicio, fim: m.fim });
  }
  const f = peca?.fundamentos;
  if (f?.atual) {
    for (const x of f.fundamentos) if ((x.situacao === "com_ressalva" || x.situacao === "sem_veredito") && x.motivo) pontos.push({ chave: `fundamento-${x.afirmacao}`, tipo: "fundamento", mensagem: x.motivo, ...emTexto(x.afirmacao) });
    if (f.semLigacao === "ia_falhou") pontos.push({ chave: "fundamentos-ia-falhou", tipo: "conferencia", mensagem: "A IA não auditou os fundamentos agora. Confira de novo.", inicio: null, fim: null });
  } else if (f) pontos.push({ chave: "fundamentos-velhos", tipo: "conferencia", mensagem: "O texto mudou depois da auditoria assistida dos fundamentos. Confira de novo.", inicio: null, fim: null });
  return pontos.sort((a, b) => (a.inicio ?? -1) - (b.inicio ?? -1));
}

function Lista({ pontos, aoIr }: { pontos: readonly PontoNaLista[]; aoIr?: (p: PontoNaLista) => void }) {
  return (
    <ul className="dc-pontos" aria-label="Pontos em aberto">
      {pontos.map((p) => {
        const Icone = ICONES[p.tipo];
        const conteudo = (
          <>
            <Icone aria-hidden />
            <span>{p.mensagem}</span>
          </>
        );
        return (
          <li key={p.chave}>
            {aoIr && p.inicio !== null ? (
              <button type="button" className="dc-pontos__item" onClick={() => aoIr(p)}>
                {conteudo}
              </button>
            ) : (
              <span className="dc-pontos__item dc-pontos__item--fixo">{conteudo}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * As citações "não verificadas" do texto atual, uma por linha, com o botão de
 * confirmar. A revisão só passa com todas confirmadas; quem confirmou e quando
 * fica no registro da revisão.
 */
function CitacoesAConfirmar({ itens, aoConfirmar, confirmando }: { itens: readonly CitacaoAConfirmar[]; aoConfirmar: (c: CitacaoAConfirmar) => void; confirmando: string | null }) {
  const faltam = itens.filter((c) => !c.confirmacao).length;
  return (
    <>
      <p className="dc-citacoes__nota dc-pontos__vazio">
        {faltam
          ? `Para marcar como revisada, confirme cada citação não verificada: ${faltam === 1 ? "falta 1" : `faltam ${faltam}`}. Confira na fonte antes de confirmar. O DOCX sai mesmo assim.`
          : "Todas as citações não verificadas foram confirmadas. A confirmação fica no registro da revisão."}
      </p>
      <ul className="dc-pontos" aria-label="Citações a confirmar">
        {itens.map((c) => (
          <li key={`${c.chave}-${c.trecho}`}>
            <div className="dc-pontos__item dc-pontos__item--fixo">
              {c.confirmacao ? <BadgeCheck aria-hidden /> : <Scale aria-hidden />}
              <span>
                <strong>{c.trecho}</strong>: {c.motivo}{" "}
                {c.confirmacao ? (
                  <span className="dc-nota">
                    Confirmada{c.confirmacao.por ? ` por ${c.confirmacao.por.apelido}` : ""} em {diaCurto(diaDoInstante(c.confirmacao.em))} às {hora(c.confirmacao.em)}.
                  </span>
                ) : (
                  <Botao pequeno onClick={() => aoConfirmar(c)} ocupado={confirmando === `${c.chave}-${c.trecho}`} disabled={confirmando !== null}>
                    Confirmar esta citação
                  </Botao>
                )}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

export function AntesDeProtocolar({
  pontos,
  aoIr,
  conferida,
  aConfirmar,
  aoConfirmar,
  confirmando = null,
}: {
  pontos: readonly PontoNaLista[];
  aoIr: (p: PontoNaLista) => void;
  /** O estado do texto salvo; ausente enquanto a pessoa edita. */
  conferida?: EstadoConferida;
  aConfirmar?: readonly CitacaoAConfirmar[];
  aoConfirmar?: (c: CitacaoAConfirmar) => void;
  /** A citação que está sendo confirmada agora (chave e trecho). */
  confirmando?: string | null;
}) {
  const nota = conferida && (conferida.conferida ? "conferida" : "não conferida");
  return (
    <Painel titulo="Antes de protocolar" acao={<span className="dc-nota">{[pontos.length ? (pontos.length === 1 ? "1 ponto" : `${pontos.length} pontos`) : "sem pontos", nota].filter(Boolean).join(" · ")}</span>} corpo={false}>
      {pontos.length ? <Lista pontos={pontos} aoIr={aoIr} /> : <p className="dc-citacoes__nota dc-pontos__vazio">Sem colchete, campo vazio, frase quebrada ou marca interna no texto. Confira os fatos nos autos antes de protocolar.</p>}
      {conferida && (
        <p className="dc-citacoes__nota dc-pontos__vazio">
          {conferida.conferida
            ? "Peça conferida no texto atual: citações verificadas, fatos ligados aos autos e fundamentos ligados à lei ou ao julgado. A auditoria dos fundamentos é assistida por IA e pode não ter achado toda afirmação."
            : `Ainda não conferida. ${conferida.faltam.join(" ")}`}
        </p>
      )}
      {aConfirmar && aConfirmar.length > 0 && aoConfirmar && <CitacoesAConfirmar itens={aConfirmar} aoConfirmar={aoConfirmar} confirmando={confirmando} />}
    </Painel>
  );
}

/** O aviso na hora de baixar: mostra o que falta, e o download continua à mão. */
export function AvisoAoBaixar({ aberto, pontos, docx, aoFechar }: { aberto: boolean; pontos: readonly PontoNaLista[]; docx: string | undefined; aoFechar: () => void }) {
  return (
    <Dialogo
      aberto={aberto}
      aoFechar={aoFechar}
      titulo="Antes de protocolar"
      descricao={`${pontos.length === 1 ? "Há 1 ponto em aberto" : `Há ${pontos.length} pontos em aberto`} nesta peça. O DOCX sai com o que falta marcado em amarelo.`}
      className="dc-dialogo--versoes"
      acoes={
        <>
          <Botao variante="fantasma" onClick={aoFechar}>
            Voltar ao texto
          </Botao>
          <a className="dc-btn dc-btn--primaria dc-btn--md" href={docx} download onClick={aoFechar}>
            Baixar assim mesmo
          </a>
        </>
      }
    >
      <Lista pontos={pontos} />
    </Dialogo>
  );
}
