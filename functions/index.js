// Página inicial: põe o endereço completo na imagem que aparece ao compartilhar o link (WhatsApp, Instagram...).
export async function onRequestGet({ request, next }) {
  const res = await next();
  if (!(res.headers.get('content-type') || '').includes('text/html')) return res;
  const { origin } = new URL(request.url);
  return new HTMLRewriter()
    .on('meta[property="og:image"]', { element: (e) => { e.setAttribute('content', origin + '/compartilhar.png'); } })
    .on('meta[property="og:url"]', { element: (e) => { e.setAttribute('content', origin + '/'); } })
    .transform(res);
}
