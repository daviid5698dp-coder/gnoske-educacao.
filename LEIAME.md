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
4. Logo depois, abra `/entrar/#criar` e crie a sua conta. **A primeira conta criada vira admin.**

## Robô do WhatsApp (opcional, depois)

No Cloudflare, em Settings › Variables and secrets do projeto, crie:

- `WA_TOKEN`: token da API oficial do WhatsApp (Meta).
- `WA_PHONE_ID`: ID do número na Meta.
- `WA_VERIFY_TOKEN`: uma palavra secreta que você inventa.
- `WA_APP_SECRET`: segredo do app da Meta (confere que a mensagem veio mesmo da Meta).

Na Meta, o webhook é `https://SEU-SITE/api/whatsapp`, com o mesmo `WA_VERIFY_TOKEN`, assinando o campo `messages`.

## Teste local

```
npx wrangler d1 execute gnoske-db --local --file=schema.sql
npx wrangler pages dev public
```
