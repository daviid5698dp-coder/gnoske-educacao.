// Entrada do Worker (Cloudflare Workers com arquivos estáticos).
// /api/* vai para o servidor em functions/api; a página inicial ganha o endereço certo
// na imagem de compartilhar; o resto são as páginas da pasta public.
import { onRequest as api } from '../functions/api/[[path]].js';
import { onRequestGet as home } from '../functions/index.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const waitUntil = (p) => ctx.waitUntil(p);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      const path = url.pathname.slice(5).split('/').filter(Boolean).map((p) => {
        try { return decodeURIComponent(p); } catch { return p; }
      });
      return api({ request, env, params: { path }, waitUntil });
    }
    if (url.pathname === '/' && request.method === 'GET') {
      return home({ request, env, waitUntil, next: () => env.ASSETS.fetch(request) });
    }
    return env.ASSETS.fetch(request);
  },
};
