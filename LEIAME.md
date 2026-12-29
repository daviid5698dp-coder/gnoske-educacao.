# Gnoske Educação · site e plataforma

Site público (`/`), página de entrar (`/entrar/`) e três painéis separados:

- `/admin/`: site, pessoas, aulas, inscritos, robô do WhatsApp, aulões, dúvidas, feedbacks e ajustes.
- `/professor/`: lançar aulas colando o link do YouTube, aulões e dúvidas.
- `/aluno/`: curso, aulas vistas e pendentes, avisos, aulões, dúvidas e avaliação.

Tudo roda grátis no Cloudflare Pages, com o banco D1 `gnoske-db` (ligado pelo `wrangler.toml`).

## Como colocar no ar

1. Cloudflare › Workers & Pages › Create › Pages › Import an existing Git repository.
2. Escolha este repositório. Framework: None. Build command: vazio. Output directory: `public`.
3. Save and Deploy.
4. Se o banco estiver vazio: D1 › `gnoske-db` › Console, cole o conteúdo de `schema.sql` e execute.
5. Logo depois, abra `/entrar/#criar` e crie a sua conta. **A primeira conta criada vira admin.**

## O que preencher no painel (Admin › Site e ajustes)

Fotos e história do Sammy, preço, link de pagamento, redes, PDF grátis, grupo e responsável pelo site. O que estiver vazio não aparece no site.

`/termos/` e `/privacidade/` são um texto inicial: peça a revisão de um advogado antes de vender.

## Robô do WhatsApp (opcional, depois)

No Cloudflare, em Settings › Variables and secrets do projeto, crie:

- `WA_TOKEN`: token da API oficial do WhatsApp (Meta).
- `WA_PHONE_ID`: ID do número na Meta.
- `WA_VERIFY_TOKEN`: uma palavra secreta que você inventa.
- `WA_APP_SECRET`: segredo do app da Meta. Sem ele o robô recusa as mensagens, para ninguém se passar pela Meta.

Na Meta, o webhook é `https://SEU-SITE/api/whatsapp`, com o mesmo `WA_VERIFY_TOKEN`, assinando o campo `messages`.

## Teste local

```
npx wrangler d1 execute gnoske-db --local --file=schema.sql
npx wrangler pages dev public
```
