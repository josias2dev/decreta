/**
 * O PostHog da landing: cada visita, de onde veio, o que clicou e a gravação da sessão, com os
 * campos digitados mascarados. Só liga quando o servidor põe a chave na página (meta decreta-ph,
 * apps/api/src/app.ts), e só depois que a página terminou de carregar e o navegador ficou livre:
 * a landing nunca espera por ele. O script vem da mesma origem (/api/sinal/static/array.js),
 * que a API repassa ao PostHog, então o CSP segue só com 'self'.
 */
type Fila = unknown[] & { _i?: unknown[]; __SV?: number };

export function ligarVisitas(): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="decreta-ph"]');
  const chave = meta?.content;
  const api = meta?.dataset.api;
  const ui = meta?.dataset.ui;
  if (!chave || !api) return;

  const carregar = () => {
    const janela = window as unknown as { posthog?: Fila };
    if (janela.posthog) return;
    // O mesmo que o trecho oficial do PostHog faz: a configuração espera na fila até o array.js chegar.
    const fila: Fila = [];
    fila._i = [
      [
        chave,
        {
          api_host: api,
          ui_host: ui,
          person_profiles: "identified_only",
          // Sem cookie: o visitante que volta é reconhecido pelo armazenamento local do navegador.
          persistence: "localStorage",
          capture_pageview: true,
          capture_pageleave: true,
          disable_surveys: true,
          session_recording: { maskAllInputs: true },
        },
        "posthog",
      ],
    ];
    fila.__SV = 1;
    janela.posthog = fila;
    const script = document.createElement("script");
    script.async = true;
    script.src = `${api}/static/array.js`;
    document.head.appendChild(script);
  };

  const quandoLivre = () => ("requestIdleCallback" in window ? requestIdleCallback(carregar, { timeout: 4000 }) : setTimeout(carregar, 1500));
  if (document.readyState === "complete") quandoLivre();
  else addEventListener("load", quandoLivre, { once: true });
}
