# Gnoske Educação · site e plataforma

Site público (`/`), página de entrar (`/entrar/`) e três painéis separados:

- `/inscricao/`: inscrição completa no curso. Cria a conta, guarda em Inscritos e avisa o professor por e-mail.
- `/admin/`: site, pessoas, aulas, inscritos, robô do WhatsApp, aulões, dúvidas, feedbacks e ajustes.
- `/professor/`: lançar aulas colando o link do YouTube, aulões e dúvidas.
- `/aluno/`: curso, aulas vistas e pendentes, avisos, aulões, dúvidas e avaliação.

Tudo roda grátis no Cloudflare Workers (com os arquivos de `public`), com o banco D1 `gnoske-db` (ligado pelo `wrangler.toml`). A entrada é `src/worker.js`, que manda `/api/*` para `functions/api`.

## Como colocar no ar

1. Cloudflare › Workers & Pages › Create › Import a repository (Workers).
2. Escolha este repositório. Build command: vazio. Deploy command: `npx wrangler deploy`.
3. Deploy. Cada envio para o GitHub publica de novo sozinho.
4. As tabelas do banco são criadas sozinhas no primeiro acesso (veja `lib/schema.js`).
5. Assim que o site abrir, abra `/entrar/#criar` e crie a sua conta. **A primeira conta criada vira admin.**

## O que preencher no painel (Admin › Site e ajustes)

Fotos e história do Sammy, preço, link de pagamento, redes, PDF grátis, grupo e responsável pelo site. O que estiver vazio não aparece no site.

`/termos/` e `/privacidade/` são um texto inicial: peça a revisão de um advogado antes de vender.

## Aviso de inscrição por e-mail

Funciona pelo Resend (grátis até 100 e-mails por dia e 3.000 por mês).

1. Crie a conta em resend.com **com o mesmo e-mail que vai receber as inscrições**. Sem domínio próprio, o Resend só entrega para o e-mail da conta.
2. Em API Keys, crie uma chave com permissão só de envio.
3. No Cloudflare, em Settings › Variables and secrets do projeto, crie o segredo `RESEND_API_KEY` com essa chave e publique de novo.
4. Em Admin › Site e ajustes, preencha o e-mail do professor e toque em "Enviar e-mail de teste".

Com domínio verificado no Resend, crie também `MAIL_FROM`, como `Gnoske <avisos@seudominio.com.br>`, e o aviso pode ir para qualquer e-mail.

## Robô do WhatsApp (opcional, depois)

No Cloudflare, em Settings › Variables and secrets do projeto, crie:

- `WA_TOKEN`: token da API oficial do WhatsApp (Meta).
- `WA_PHONE_ID`: ID do número na Meta.
- `WA_VERIFY_TOKEN`: uma palavra secreta que você inventa.
- `WA_APP_SECRET`: segredo do app da Meta. Sem ele o robô recusa as mensagens, para ninguém se passar pela Meta.

- `WA_TEMPLATE` (opcional): nome de um modelo de mensagem aprovado pela Meta, com o nome da pessoa em `{{1}}`. Com ele, o robô manda a primeira mensagem sozinho após a inscrição grátis. A Meta cobra por modelo entregue.
- `WA_TEMPLATE_LANG` (opcional): idioma do modelo. O padrão é `pt_BR`.

Na Meta, o webhook é `https://SEU-SITE/api/whatsapp`, com o mesmo `WA_VERIFY_TOKEN`, assinando o campo `messages`.

## Teste local

```
npx wrangler dev
```
