/**
 * O PostHog da landing pela mesma origem: o navegador manda os eventos e a gravação da sessão para
 * /api/sinal/*, e daqui eles seguem para o PostHog. Assim o CSP continua só com 'self', os
 * bloqueadores de anúncio não cortam as visitas e nenhum cookie do Decreta sai daqui: só passam o
 * corpo, o tipo dele, o navegador e o IP de quem visitou (para o PostHog saber a cidade).
 */
import type { Context } from "hono";
import { ipDoPedido } from "./limitador.ts";

export const CAMINHO_DO_SINAL = "/api/sinal";

/** Um lote de eventos ou um pedaço da gravação, já comprimidos pelo navegador, fica bem abaixo disto. */
const TETO_DO_SINAL_BYTES = 5 * 1024 * 1024;

/** https://us.i.posthog.com → https://us-assets.i.posthog.com (os scripts: array.js, recorder.js). */
export function hostDosArquivos(host: string): string {
  return host.replace(/^https:\/\/(us|eu)\.i\.posthog\.com/, "https://$1-assets.i.posthog.com");
}

/** Para onde vai o pedido: /static/* nos arquivos do PostHog, o resto na ingestão. Null para caminho estranho. */
export function destinoDoSinal(path: string, busca: string, host: string): string | null {
  const resto = path.slice(CAMINHO_DO_SINAL.length);
  if (!resto.startsWith("/") || resto.includes("..") || resto.includes("//")) return null;
  const base = resto.startsWith("/static/") ? hostDosArquivos(host) : host;
  return `${base.replace(/\/$/, "")}${resto}${busca}`;
}

export function repassarSinal(host: string) {
  return async (c: Context) => {
    const url = new URL(c.req.url);
    const destino = destinoDoSinal(url.pathname, url.search, host);
    if (!destino) return c.notFound();
    const metodo = c.req.method;
    if (metodo !== "GET" && metodo !== "POST") return c.body(null, 405);

    const tamanho = Number(c.req.header("content-length") ?? 0);
    if (tamanho > TETO_DO_SINAL_BYTES) return c.json({ erro: "muito_grande" }, 413);

    // Só o que o PostHog precisa. Cookie, authorization e o resto ficam aqui.
    const headers = new Headers();
    for (const nome of ["content-type", "content-encoding", "user-agent", "accept"]) {
      const v = c.req.header(nome);
      if (v) headers.set(nome, v);
    }
    const ip = ipDoPedido(c);
    if (ip) headers.set("x-forwarded-for", ip);

    let corpo: ArrayBuffer | undefined;
    if (metodo === "POST") {
      corpo = await c.req.arrayBuffer();
      if (corpo.byteLength > TETO_DO_SINAL_BYTES) return c.json({ erro: "muito_grande" }, 413);
    }

    let resposta: Response;
    try {
      resposta = await fetch(destino, { method: metodo, headers, body: corpo, redirect: "manual", signal: AbortSignal.timeout(15_000) });
    } catch {
      // O PostHog fora do ar não pode virar erro na landing: a visita só deixa de contar.
      return c.body(null, 502);
    }
    // O fetch já descomprime: o corpo sai sem content-encoding e sem o tamanho antigo, e sem cookie do PostHog.
    const saida = new Headers();
    for (const nome of ["content-type", "cache-control"]) {
      const v = resposta.headers.get(nome);
      if (v) saida.set(nome, v);
    }
    return new Response(resposta.body, { status: resposta.status, headers: saida });
  };
}
