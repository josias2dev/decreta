/**
 * O documento aberto por cima da tela em que a pessoa está: o "evento 17" do
 * briefing, a fonte da IA, o documento de uma movimentação. Fechar volta para
 * onde ela estava, sem trocar de tela. O link continua sendo o endereço da
 * tela de Documentos: Ctrl+clique (ou o botão do meio) abre lá, em outra aba.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Download, ExternalLink, FolderOpen, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Radix as D } from "@/componentes/dialogo";
import { IconeDoArquivo } from "@/componentes/icone-arquivo";
import { Carregando } from "@/componentes/ui";
import { abreNoNavegador, urlDoArquivo, VerDocumento } from "@/componentes/ver-documento";
import { api } from "@/lib/api";
import { useCelular } from "@/lib/celular";
import { tamanho } from "@/lib/formato";
import type { Documento } from "@/lib/tipos";
import { cn } from "@/lib/util";

/** Processo · evento 17 · 5 p. · 12 KB */
const sobre = (d: Documento) => [d.processo?.titulo ?? d.cliente?.nome, d.evento != null && `evento ${d.evento}`, d.paginas && `${d.paginas} p.`, tamanho(d.tamanho)].filter(Boolean).join(" · ");

/** Clique comum abre a folha; com Ctrl, Shift, Cmd ou o botão do meio, o navegador faz o de sempre (outra aba). */
const cliqueComum = (e: React.MouseEvent) => e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;

export function LinkDoDocumento({ id, pagina, className, title, rotulo, children }: { id: string; pagina?: number; className?: string; title?: string; rotulo?: string; children: ReactNode }) {
  const [aberto, setAberto] = useState(false);
  return (
    <>
      <Link
        to="/documentos"
        search={{ doc: id, ...(pagina ? { pagina } : {}) }}
        className={className}
        title={title}
        aria-label={rotulo}
        onClick={(e) => {
          if (!cliqueComum(e)) return;
          e.preventDefault();
          e.stopPropagation();
          setAberto(true);
        }}
      >
        {children}
      </Link>
      {aberto && <FolhaDoDocumento id={id} pagina={pagina} aoFechar={() => setAberto(false)} />}
    </>
  );
}

function FolhaDoDocumento({ id, pagina, aoFechar }: { id: string; pagina?: number; aoFechar: () => void }) {
  const celular = useCelular();
  const doc = useQuery({ queryKey: ["documentos", "um", id], queryFn: () => api<Documento>(`/documentos/${id}`), retry: false });
  const d = doc.data;
  const nome = d?.nome ?? "Documento";
  return (
    <D.Root open onOpenChange={(v) => !v && aoFechar()}>
      <D.Portal>
        <D.Overlay className="dc-veu-dialogo" />
        <D.Content className={cn("dc-folha-doc dc-doc", celular && "dc-celular")} aria-describedby={undefined}>
          <header className="dc-doc__topo">
            {d && <IconeDoArquivo nome={d.nome} mime={d.mime} />}
            <span className="dc-celula min-w-0 flex-1">
              <D.Title className="dc-doc__nome" title={nome}>
                {nome}
              </D.Title>
              {d && <span className="dc-celula__2 truncate">{sobre(d)}</span>}
            </span>
            <span className="dc-doc__acoes">
              {d && abreNoNavegador(d.mime) && (
                <a className="dc-btn dc-btn--fantasma dc-btn--sm" href={`${urlDoArquivo(id)}?ver=1`} target="_blank" rel="noreferrer" aria-label="Abrir em outra aba" title="Abrir em outra aba">
                  <ExternalLink />
                </a>
              )}
              {d && (
                <a className="dc-btn dc-btn--fantasma dc-btn--sm" href={urlDoArquivo(id)} aria-label={`Baixar ${d.nome}`} title="Baixar">
                  <Download />
                </a>
              )}
              <Link to="/documentos" search={{ doc: id, ...(pagina ? { pagina } : {}) }} className="dc-btn dc-btn--fantasma dc-btn--sm" aria-label="Abrir na tela de Documentos" title="Abrir na tela de Documentos">
                <FolderOpen />
              </Link>
              <span className="dc-doc__divisa" aria-hidden />
              <D.Close className="dc-btn dc-btn--fantasma dc-btn--sm" aria-label="Fechar o documento" title="Fechar">
                <X />
              </D.Close>
            </span>
          </header>
          {d ? (
            <VerDocumento d={d} pagina={pagina} naPagina={celular} className="dc-doc__ver" />
          ) : doc.isError ? (
            <p className="dc-nota m-0 p-[var(--respiro-painel)]">Não consegui abrir este documento. Ele pode ter sido apagado.</p>
          ) : (
            <div className="p-[var(--respiro-painel)]">
              <Carregando linhas={4} />
            </div>
          )}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
