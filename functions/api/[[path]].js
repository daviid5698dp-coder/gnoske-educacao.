// API da Gnoske Educação: roda no Cloudflare Pages Functions com o banco D1 (binding DB).
// Rotas: /api/...  Papéis: admin, professor, aluno.

import { ensureSchema } from '../../lib/schema.js';

const SESSION_DAYS = 30;
const MAX_FILE = 1_900_000; // D1 guarda até ~2 MB por linha
const MODULES = 8;

/* ---------------- utilidades ---------------- */
const now = () => new Date().toISOString();
const today = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); // horário de Brasília
const uid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 16);
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const digits = (v) => String(v ?? '').replace(/\D/g, '');
const emailOk = (e) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e);

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}
const err = (msg, status = 400) => json({ error: msg }, status);

async function sha256(text) {
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}
async function hashPass(pass, saltB64) {
  const salt = saltB64 ? Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0)) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
  return { hash: b64(bits), salt: b64(salt) };
}
function sameText(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/* vídeo: entende link ou código colado (igual ao painel) */
function parseVideo(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  let url = s;
  const m = s.match(/src=["']([^"']+)["']/i);
  if (m) url = m[1];
  let u;
  try { u = new URL(url.startsWith('http') ? url : 'https://' + url); } catch { return null; }
  const h = u.hostname.replace(/^www\.|^m\./, '');
  const ok = (src, vid, full = '') => (vid && /^[\w-]+$/.test(vid) ? { src, vid, full } : null);
  if (h === 'youtu.be') return ok('youtube', u.pathname.slice(1).split('/')[0]);
  if (/(^|\.)youtube(-nocookie)?\.com$/.test(h)) return ok('youtube', u.searchParams.get('v') || (u.pathname.match(/\/(embed|shorts|live|v)\/([\w-]{6,})/) || [])[2]);
  if (/(^|\.)vimeo\.com$/.test(h)) return ok('vimeo', (u.pathname.match(/(\d{5,})/) || [])[1]);
  if (/(^|\.)pandavideo\.com(\.br)?$/.test(h) && u.protocol === 'https:') return ok('panda', u.searchParams.get('v'), u.href);
  if (/(^|\.)(mediadelivery\.net|b-cdn\.net)$/.test(h) && u.protocol === 'https:') return ok('bunny', u.pathname.split('/').filter(Boolean).pop(), u.href);
  return null;
}

/* ---------------- sessão ---------------- */
function getCookie(req, name) {
  const c = req.headers.get('cookie') || '';
  const m = c.match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? m[1] : '';
}
async function currentUser(env, req) {
  const tok = getCookie(req, 'gs');
  if (!tok || tok.length < 20) return null;
  const row = await env.DB.prepare(
    'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?'
  ).bind(await sha256(tok), Date.now()).first();
  return row || null;
}
async function newSession(env, userId) {
  const tok = hex(crypto.getRandomValues(new Uint8Array(32)));
  const exp = Date.now() + SESSION_DAYS * 86400e3;
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(await sha256(tok), userId, exp).run();
  await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(Date.now()).run();
  return `gs=${tok}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`;
}
const publicUser = (u) => u && { id: u.id, name: u.name, email: u.email, role: u.role, status: u.status };

async function settingsMap(env) {
  const { results } = await env.DB.prepare('SELECT key, value FROM settings').all();
  return Object.fromEntries(results.map((r) => [r.key, r.value]));
}

const firstName = (n) => String(n || '').trim().split(/\s+/)[0];
/* aula grátis: o vídeo configurado em Site e ajustes (só sai depois da inscrição) */
function freeLesson(s) {
  const v = parseVideo(s.freeVideo);
  if (!v) return null;
  const embed = v.src === 'youtube' ? `https://www.youtube-nocookie.com/embed/${v.vid}?rel=0` : v.src === 'vimeo' ? `https://player.vimeo.com/video/${v.vid}` : v.full;
  const link = v.src === 'youtube' ? `https://youtu.be/${v.vid}` : v.src === 'vimeo' ? `https://vimeo.com/${v.vid}` : v.full;
  return { title: s.freeTitle || 'Aula grátis', embed, link };
}
const waLink = (s, text) => `https://wa.me/${digits(s.whatsapp)}?text=${encodeURIComponent(text)}`;
const LEAD_MSG = 'Oi, Sammy! Eu sou {nome} e acabei de fazer a inscrição grátis no site da Gnoske.';

/* ---------------- e-mail para o professor (Resend) ---------------- */
async function sendMail(env, { to, subject, text, replyTo }) {
  if (!env.RESEND_API_KEY) return 'Falta a chave RESEND_API_KEY no Cloudflare.';
  if (!to) return 'Falta o e-mail que recebe as inscrições.';
  let error = '';
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: env.MAIL_FROM || 'Gnoske Educação <onboarding@resend.dev>', to: [to], subject: subject.replace(/[\r\n]+/g, ' ').slice(0, 180), text, ...(replyTo ? { reply_to: replyTo } : {}) }),
    });
    if (!r.ok) error = `O serviço de e-mail recusou (${r.status}): ${clip((await r.json().catch(() => ({}))).message, 200)}`;
  } catch { error = 'O serviço de e-mail não respondeu.'; }
  // guarda o resultado para aparecer no painel
  await env.DB.prepare('INSERT INTO settings (key, value) VALUES (\'mailError\', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(error).run();
  return error;
}

/* ---------------- WhatsApp (API oficial da Meta) ---------------- */
// Primeira mensagem para quem se inscreveu: a Meta só aceita um modelo aprovado, com o nome em {{1}}.
async function waWelcome(env, wa, name) {
  if (!env.WA_TOKEN || !env.WA_PHONE_ID || !env.WA_TEMPLATE) return;
  const to = wa.startsWith('55') && wa.length >= 12 ? wa : '55' + wa;
  const r = await fetch(`https://graph.facebook.com/v21.0/${env.WA_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.WA_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: {
      name: env.WA_TEMPLATE, language: { code: env.WA_TEMPLATE_LANG || 'pt_BR' },
      components: [{ type: 'body', parameters: [{ type: 'text', text: firstName(name) }] }],
    } }),
  });
  if (!r.ok) console.error('whatsapp modelo', r.status, await r.text());
}
// Acha a inscrição pelo número: compara DDD e os 8 últimos, porque o nono dígito e o 55 podem faltar.
async function leadByWa(env, wa) {
  const ddd = (n) => (n.startsWith('55') && n.length >= 12 ? n.slice(2) : n).slice(0, 2);
  const { results } = await env.DB.prepare('SELECT name, wa FROM leads WHERE substr(wa, -8) = ? ORDER BY created_at DESC LIMIT 10').bind(wa.slice(-8)).all();
  return results.find((l) => ddd(l.wa) === ddd(wa)) || null;
}
async function waSend(env, to, body) {
  if (!env.WA_TOKEN || !env.WA_PHONE_ID) return;
  await fetch(`https://graph.facebook.com/v21.0/${env.WA_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.WA_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: body.slice(0, 4000) } }),
  });
}
async function waSendDoc(env, to, link, filename) {
  if (!env.WA_TOKEN || !env.WA_PHONE_ID) return;
  await fetch(`https://graph.facebook.com/v21.0/${env.WA_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { authorization: `Bearer ${env.WA_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'document', document: { link, filename } }),
  });
}
async function verifyMetaSignature(env, req, raw) {
  if (!env.WA_APP_SECRET) return false; // sem o segredo não dá para saber se foi a Meta que chamou
  const sig = (req.headers.get('x-hub-signature-256') || '').replace(/^sha256=/, '');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.WA_APP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)));
  return sig.length === mac.length && sameText(sig, mac);
}
async function botStep(env, origin, wa, text) {
  const t = text.trim();
  const st = (await env.DB.prepare('SELECT * FROM bot_state WHERE wa = ?').bind(wa).first()) || { step: 0, data: '{}' };
  const data = JSON.parse(st.data || '{}');
  let step = st.step;
  const out = [];
  const s = await settingsMap(env);
  const known = step === 0 ? await leadByWa(env, wa) : null;
  const aula = freeLesson(s);
  if (known) { // já se inscreveu no site: chama pelo nome e não pergunta tudo de novo
    out.push(`Oi, ${firstName(known.name)}! Aqui é o robô da Gnoske Educação. Que bom ter você por aqui.`);
    if (aula) out.push(`Esta é a sua aula grátis: ${aula.link}`);
    if (s.pdfId) out.push({ doc: `${origin}/api/files/${s.pdfId}`, name: s.pdfName || 'pdf-gratis.pdf' });
    if (s.group) out.push(`E este é o grupo da LOGOS: ${s.group}`);
    out.push(`Gostou e quer o curso completo? Faça a inscrição aqui: ${origin}/inscricao/\nSe tiver dúvida, escreva que o Sammy te responde.`);
    step = 4;
  } else if ((step === 0 || step === 4) && /pre[cç]o|valor|quanto custa/i.test(t)) {
    out.push(s.price ? `O curso LOGOS custa ${s.price}${s.priceNote ? '. ' + s.priceNote : ''}. Inscrição: ${origin}/inscricao/` : 'O Sammy te passa o valor por aqui.');
  } else if ((step === 0 || step === 4) && /inscri|inscrev|matr[ií]cul/i.test(t)) {
    out.push(`A inscrição no curso LOGOS é por aqui: ${origin}/inscricao/`);
  } else if (step === 0 || step === 4) {
    if (/^(s|sim)$|pdf|quero/i.test(t)) { out.push('Ótimo! Qual é o seu nome?'); step = 1; }
    else if (step === 0) { out.push('Oi! Aqui é a Gnoske Educação. Quer receber o PDF grátis com os erros que podem estar travando o seu estudo? Responda SIM para começar. Se for outro assunto, o Sammy te responde pessoalmente por aqui.'); }
    else { return; } // conversa já concluída: deixa o Sammy responder
  } else if (step === 1) {
    if (t.length < 2) out.push('Pode me dizer seu nome?');
    else { data.name = clip(t, 80); out.push(`Prazer, ${data.name.split(' ')[0]}! O que você estuda hoje? (escola, faculdade, ENEM, concurso...)`); step = 2; }
  } else if (step === 2) {
    data.study = clip(t, 120); out.push('Anotado. Qual é o seu e-mail? Se preferir não dizer, responda PULAR.'); step = 3;
  } else if (step === 3) {
    if (!/^pular$/i.test(t) && !emailOk(t)) out.push('Esse e-mail parece incompleto. Escreva de novo ou responda PULAR.');
    else {
      data.email = /^pular$/i.test(t) ? '' : clip(t, 190);
      await env.DB.prepare('INSERT INTO leads (id, name, wa, email, study, source, consent, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)')
        .bind(uid(), data.name || 'Sem nome', wa, data.email, data.study || '', 'Robô do WhatsApp', now()).run();
      if (s.pdfId) out.push({ doc: `${origin}/api/files/${s.pdfId}`, name: s.pdfName || 'pdf-gratis.pdf' });
      out.push(s.pdfId ? 'Prontinho! Aqui está o seu PDF.' : 'Prontinho! O PDF chega aqui assim que estiver pronto.');
      if (aula) out.push(`Esta é a sua aula grátis: ${aula.link}`);
      out.push(s.group ? `E este é o link para entrar no grupo da LOGOS: ${s.group}` : 'O link do grupo da LOGOS chega aqui assim que estiver pronto.');
      step = 4;
    }
  }
  await env.DB.prepare('INSERT INTO bot_state (wa, step, data, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(wa) DO UPDATE SET step = excluded.step, data = excluded.data, updated_at = excluded.updated_at')
    .bind(wa, step, JSON.stringify(data), now()).run();
  for (const m of out) {
    if (typeof m === 'string') await waSend(env, wa, m);
    else await waSendDoc(env, wa, m.doc, m.name);
  }
}

const ENROLL = 'Inscrição no curso';

/* ---------------- dados por papel ---------------- */
async function stateFor(env, u) {
  const db = env.DB;
  const s = await settingsMap(env);
  const lessonsQ = u.role === 'aluno'
    ? db.prepare("SELECT l.*, a.name AS author FROM lessons l LEFT JOIN users a ON a.id = l.author_id WHERE l.status = 'publicado' ORDER BY l.module, l.created_at")
    : db.prepare('SELECT l.*, a.name AS author FROM lessons l LEFT JOIN users a ON a.id = l.author_id ORDER BY l.module, l.created_at');
  const out = {
    me: publicUser(u),
    modules: MODULES,
    lessons: (await lessonsQ.all()).results,
    lives: (await db.prepare('SELECT * FROM lives WHERE date >= ? ORDER BY date, time').bind(today()).all()).results,
    settings: { whatsapp: s.whatsapp, waMsg: s.waMsg, group: s.group, pdfId: s.pdfId, pdfName: s.pdfName },
  };
  if (u.role === 'aluno') {
    out.seenAt = u.seen_at;
    if (u.status !== 'ativo') {
      out.enrolled = !!(await db.prepare('SELECT id FROM leads WHERE email = ? AND source = ?').bind(u.email, ENROLL).first());
      out.buyUrl = s.buyUrl || ''; out.lessons = []; out.lives = []; out.progress = {}; out.questions = []; out.myFeedback = null; return out;
    }
    out.progress = Object.fromEntries((await db.prepare('SELECT lesson_id, state FROM progress WHERE user_id = ?').bind(u.id).all()).results.map((r) => [r.lesson_id, r.state]));
    out.questions = (await db.prepare('SELECT * FROM questions WHERE user_id = ? ORDER BY created_at DESC').bind(u.id).all()).results;
    out.myFeedback = await db.prepare('SELECT * FROM feedback WHERE user_id = ?').bind(u.id).first();
    return out;
  }
  out.questions = (await db.prepare('SELECT q.*, u.name AS student FROM questions q LEFT JOIN users u ON u.id = q.user_id ORDER BY q.answer != \'\', q.created_at DESC LIMIT 300').all()).results;
  if (u.role === 'admin') {
    out.settings = s;
    out.people = (await db.prepare('SELECT id, name, email, role, status, created_at FROM users ORDER BY created_at DESC').all()).results;
    out.leads = (await db.prepare('SELECT * FROM leads ORDER BY created_at DESC LIMIT 5000').all()).results;
    out.feedback = (await db.prepare('SELECT * FROM feedback ORDER BY created_at DESC').all()).results;
    out.mail = { ready: !!env.RESEND_API_KEY, error: s.mailError || '' };
    out.bot = { ready: !!(env.WA_TOKEN && env.WA_PHONE_ID && env.WA_VERIFY_TOKEN && env.WA_APP_SECRET) };
  }
  return out;
}

/* ---------------- roteador ---------------- */
export async function onRequest(ctx) {
  const { request: req, env, params } = ctx;
  if (!env.DB) return err('O banco de dados ainda não foi ligado ao site (binding DB).', 500);
  const path = (params.path || []).join('/');
  const method = req.method;
  const url = new URL(req.url);
  try {
    await ensureSchema(env.DB);
    // WhatsApp webhook (a Meta chama sem cookie)
    if (path === 'whatsapp') {
      if (method === 'GET') {
        const ok = env.WA_VERIFY_TOKEN && url.searchParams.get('hub.mode') === 'subscribe' && url.searchParams.get('hub.verify_token') === env.WA_VERIFY_TOKEN;
        return ok ? new Response(url.searchParams.get('hub.challenge') || '', { status: 200 }) : new Response('forbidden', { status: 403 });
      }
      if (method === 'POST') {
        const raw = await req.text();
        if (!(await verifyMetaSignature(env, req, raw))) return new Response('bad signature', { status: 401 });
        let body = {};
        try { body = JSON.parse(raw); } catch { return new Response('ok'); }
        const msgs = (body.entry || []).flatMap((e) => (e.changes || []).flatMap((c) => c.value?.messages || []));
        for (const m of msgs) if (m.type === 'text' && m.from) await botStep(env, url.origin, digits(m.from), m.text?.body || '');
        return new Response('ok');
      }
      return err('Método não aceito.', 405);
    }

    // Arquivos (PDFs e fotos). As fotos e o PDF grátis do site são públicos; os das aulas pedem login.
    if (path.startsWith('files/') && method === 'GET') {
      const id = path.slice(6);
      const f = await env.DB.prepare('SELECT * FROM files WHERE id = ?').bind(id).first();
      if (!f) return new Response('Arquivo não encontrado.', { status: 404 });
      if (!f.public) {
        const u = await currentUser(env, req);
        if (!u || (u.role === 'aluno' && u.status !== 'ativo')) return new Response('Entre na sua conta para baixar.', { status: 403 });
      }
      return new Response(new Uint8Array(f.data), { // o D1 devolve o arquivo como lista de números
        headers: {
          'content-type': f.mime,
          'content-disposition': `inline; filename="${f.name.replace(/[^\w.\- ]/g, '_')}"`,
          'cache-control': f.public ? 'public, max-age=300' : 'private, no-store',
          'x-content-type-options': 'nosniff',
        },
      });
    }

    // Proteção contra envio de outro site: toda escrita precisa deste cabeçalho.
    if (method !== 'GET' && req.headers.get('x-gnoske') !== '1') return err('Pedido recusado.', 403);

    /* ----- público ----- */
    if (path === 'public' && method === 'GET') {
      const s = await settingsMap(env);
      const wall = (await env.DB.prepare('SELECT name, city, stars, text, reply FROM feedback WHERE wall = 1 ORDER BY created_at DESC LIMIT 12').all()).results;
      const u = await currentUser(env, req);
      return json({
        whatsapp: s.whatsapp, waMsg: s.waMsg, heroTitle: s.heroTitle, heroText: s.heroText,
        instagram: s.instagram, tiktok: s.tiktok, youtube: s.youtube,
        bio: s.bio || '', facts: s.facts || '', price: s.price || '', priceNote: s.priceNote || '', buyUrl: s.buyUrl || '',
        owner: s.owner || '', contactEmail: s.contactEmail || '',
        photo: s.photoId ? `/api/files/${s.photoId}` : '', photo2: s.photo2Id ? `/api/files/${s.photo2Id}` : '',
        openSignup: s.signup === 'todos', maintenance: s.maintenance === '1', freeLesson: !!parseVideo(s.freeVideo), pdf: s.pdfId ? `/api/files/${s.pdfId}` : '', wall,
        me: publicUser(u),
      });
    }
    if (path === 'leads' && method === 'POST') {
      const b = await req.json().catch(() => ({}));
      if (b.site) return json({ ok: true }); // armadilha para robôs de spam
      const name = clip(b.name, 80), wa = digits(b.wa).slice(0, 15), email = clip(b.email, 190), study = clip(b.study, 120);
      if (name.length < 2) return err('Escreva seu nome.');
      if (wa.length < 10) return err('Escreva o WhatsApp com DDD.');
      if (!emailOk(email)) return err('Escreva um e-mail completo, como nome@email.com.');
      if (!b.consent) return err('Marque a caixa para receber as mensagens.');
      const recent = await env.DB.prepare('SELECT id FROM leads WHERE wa = ? AND created_at > ?').bind(wa, new Date(Date.now() - 600e3).toISOString()).first();
      if (!recent) {
        const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM leads WHERE created_at > ?').bind(new Date(Date.now() - 3600e3).toISOString()).first();
        if (n.n >= 300) return err('Muitos pedidos agora. Tente de novo mais tarde ou chame no WhatsApp.', 429);
        await env.DB.prepare('INSERT INTO leads (id, name, wa, email, study, source, consent, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)')
          .bind(uid(), name, wa, email, study, 'Site', now()).run();
        if (n.n < 60) ctx.waitUntil(waWelcome(env, wa, name).catch((e) => console.error('whatsapp', e))); // cada modelo pode ser cobrado pela Meta
      }
      const s = await settingsMap(env);
      return json({ ok: true, lesson: freeLesson(s), pdf: s.pdfId ? `/api/files/${s.pdfId}` : '', group: s.group || '', wa: waLink(s, (s.waLeadMsg || LEAD_MSG).replaceAll('{nome}', name)) });
    }

    // Inscrição completa no curso: cria a conta, guarda os dados e avisa o professor por e-mail.
    if (path === 'enroll' && method === 'POST') {
      const b = await req.json().catch(() => ({}));
      if (b.site) return json({ ok: true });
      let u = await currentUser(env, req);
      if (u && u.role !== 'aluno') return err('Você está na conta de ' + u.role + '. Saia dela para testar a inscrição de aluno.');
      if (u && u.status === 'bloqueado') return err('Conta bloqueada.', 403);
      const name = clip(b.name, 80), wa = digits(b.wa).slice(0, 15), pass = String(b.password || '');
      const email = u ? u.email : clip(b.email, 190).toLowerCase();
      const study = [clip(b.study, 80), clip(b.goal, 120)].filter(Boolean).join(' · ');
      if (name.length < 2) return err('Escreva seu nome.');
      if (!emailOk(email)) return err('Escreva um e-mail completo, como nome@email.com.');
      if (wa.length < 10) return err('Escreva o WhatsApp com DDD.');
      if (!u && pass.length < 8) return err('A senha precisa de pelo menos 8 caracteres.');
      if (b.terms !== true) return err('Para se inscrever, aceite os Termos de Uso e a Política de Privacidade.');
      const s = await settingsMap(env);
      const headers = {};
      if (!(await env.DB.prepare('SELECT id FROM leads WHERE email = ? AND source = ?').bind(email, ENROLL).first()) || !u) {
        const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM leads WHERE source = ? AND created_at > ?').bind(ENROLL, new Date(Date.now() - 3600e3).toISOString()).first();
        if (n.n >= 60) return err('Muitas inscrições agora. Tente de novo mais tarde ou chame no WhatsApp.', 429);
        if (!u) {
          if (!(await env.DB.prepare('SELECT id FROM users LIMIT 1').first())) return err('As inscrições ainda não abriram. Chame no WhatsApp.', 503); // a primeira conta é a do admin
          if (await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first()) return json({ error: 'Já existe uma conta com esse e-mail. Entre nela para continuar.', login: true }, 409);
          const { hash, salt } = await hashPass(pass);
          u = { id: uid(), email, status: s.signup === 'todos' ? 'ativo' : 'pendente' };
          await env.DB.prepare("INSERT INTO users (id, name, email, pass_hash, salt, role, status, seen_at, created_at) VALUES (?, ?, ?, ?, ?, 'aluno', ?, ?, ?)")
            .bind(u.id, name, email, hash, salt, u.status, now(), now()).run();
          headers['set-cookie'] = await newSession(env, u.id);
        }
        await env.DB.prepare('INSERT INTO leads (id, name, wa, email, study, source, consent, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)')
          .bind(uid(), name, wa, email, study, ENROLL, now()).run();
        const text = `Nova inscrição no curso LOGOS pelo site.\n\nNome: ${name}\nWhatsApp: ${wa}\nE-mail: ${email}\nEstuda e quer melhorar: ${study || 'não informou'}\n\n`
          + (u.status === 'ativo' ? 'O acesso às aulas já foi liberado.' : 'Depois de confirmar o pagamento, o admin libera o acesso em Pessoas.') + `\n${url.origin}/entrar/`;
        ctx.waitUntil(sendMail(env, { to: s.notifyEmail, subject: `Nova inscrição na LOGOS: ${name}`, text, replyTo: email }).then((e) => e && console.error('email', e)));
      }
      return json({ ok: true, active: u.status === 'ativo', price: s.price || '', priceNote: s.priceNote || '', buyUrl: s.buyUrl || '',
        wa: waLink(s, `Oi, Sammy! Eu sou ${name} e fiz a minha inscrição no curso LOGOS pelo site.`) }, 200, headers);
    }

    if (path === 'feedback-public' && method === 'POST') {
      const b = await req.json().catch(() => ({}));
      if (b.site) return json({ ok: true });
      const name = clip(b.name, 60), stars = parseInt(b.stars, 10), text = clip(b.text, 600);
      if (name.length < 2) return err('Escreva seu nome.');
      if (!(stars >= 1 && stars <= 5)) return err('Escolha uma nota de 1 a 5.');
      if (text.length < 5) return err('Escreva um recado curto.');
      const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM feedback WHERE created_at > ?').bind(new Date(Date.now() - 3600e3).toISOString()).first();
      if (n.n > 60) return err('Muitos recados agora. Tente de novo mais tarde.', 429);
      await env.DB.prepare('INSERT INTO feedback (id, user_id, name, city, stars, text, created_at) VALUES (?, \'\', ?, \'\', ?, ?, ?)').bind(uid(), name.split(' ')[0], stars, text, now()).run();
      return json({ ok: true });
    }

    /* ----- conta ----- */
    if (path === 'auth/signup' && method === 'POST') {
      const b = await req.json().catch(() => ({}));
      const name = clip(b.name, 80), email = clip(b.email, 190).toLowerCase(), pass = String(b.password || '');
      if (name.length < 2) return err('Escreva seu nome.');
      if (!emailOk(email)) return err('Esse e-mail parece incompleto.');
      if (pass.length < 8) return err('A senha precisa de pelo menos 8 caracteres.');
      if (b.terms !== true) return err('Para criar a conta, aceite os Termos de Uso e a Política de Privacidade.');
      if (await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first()) return err('Já existe uma conta com esse e-mail. Toque em Entrar.');
      const first = !(await env.DB.prepare('SELECT id FROM users LIMIT 1').first());
      const s = await settingsMap(env);
      const role = first ? 'admin' : 'aluno';
      const status = first || s.signup === 'todos' ? 'ativo' : 'pendente';
      const { hash, salt } = await hashPass(pass);
      const id = uid();
      await env.DB.prepare('INSERT INTO users (id, name, email, pass_hash, salt, role, status, seen_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, name, email, hash, salt, role, status, now(), now()).run();
      return json({ ok: true, role }, 200, { 'set-cookie': await newSession(env, id) });
    }
    if (path === 'auth/login' && method === 'POST') {
      const b = await req.json().catch(() => ({}));
      const email = clip(b.email, 190).toLowerCase(), pass = String(b.password || '');
      const since = Date.now() - 15 * 60e3;
      const fails = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_fails WHERE email = ? AND at > ?').bind(email, since).first();
      if (fails.n >= 8) return err('Muitas tentativas. Espere 15 minutos e tente de novo.', 429);
      const u = await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
      const check = await hashPass(pass, u ? u.salt : undefined);
      if (!u || !sameText(check.hash, u.pass_hash)) {
        await env.DB.prepare('INSERT INTO login_fails (email, at) VALUES (?, ?)').bind(email, Date.now()).run();
        return err('E-mail ou senha não conferem.', 401);
      }
      if (u.status === 'bloqueado') return err('Esta conta está bloqueada. Fale com o Sammy no WhatsApp.', 403);
      await env.DB.prepare('DELETE FROM login_fails WHERE email = ? OR at < ?').bind(email, since).run();
      return json({ ok: true, role: u.role }, 200, { 'set-cookie': await newSession(env, u.id) });
    }
    if (path === 'auth/logout' && method === 'POST') {
      const tok = getCookie(req, 'gs');
      if (tok) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(tok)).run();
      return json({ ok: true }, 200, { 'set-cookie': 'gs=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0' });
    }

    /* ----- daqui para baixo, só com login ----- */
    const u = await currentUser(env, req);
    if (!u) return err('Entre na sua conta.', 401);
    if (u.status === 'bloqueado') return err('Conta bloqueada.', 403);
    const isAdmin = u.role === 'admin', isStaff = isAdmin || u.role === 'professor';
    const activeStudent = u.role === 'aluno' && u.status === 'ativo';
    const body = method === 'GET' || method === 'DELETE' || path === 'files' ? {} : await req.json().catch(() => ({}));
    const seg = path.split('/');

    if (path === 'me' && method === 'GET') return json({ me: publicUser(u) });
    if (path === 'state' && method === 'GET') return json(await stateFor(env, u));

    if (path === 'me/password' && method === 'POST') {
      const cur = await hashPass(String(body.current || ''), u.salt);
      if (!sameText(cur.hash, u.pass_hash)) return err('A senha atual não confere.');
      if (String(body.password || '').length < 8) return err('A nova senha precisa de pelo menos 8 caracteres.');
      const { hash, salt } = await hashPass(String(body.password));
      await env.DB.batch([
        env.DB.prepare('UPDATE users SET pass_hash = ?, salt = ? WHERE id = ?').bind(hash, salt, u.id),
        env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(u.id, await sha256(getCookie(req, 'gs'))), // sai dos outros aparelhos
      ]);
      return json({ ok: true });
    }
    if (path === 'me/seen' && method === 'POST') {
      await env.DB.prepare('UPDATE users SET seen_at = ? WHERE id = ?').bind(now(), u.id).run();
      return json({ ok: true });
    }

    /* aulas */
    if (seg[0] === 'lessons') {
      if (!isStaff) return err('Sem permissão.', 403);
      if (method === 'POST' && !seg[1]) {
        const v = parseVideo(body.video);
        const title = clip(body.title, 160), mod = parseInt(body.module, 10);
        if (!title) return err('Escreva o título da aula.');
        if (!v) return err('Não reconheci o vídeo. Use YouTube, Vimeo, Panda Video ou Bunny.');
        if (!(mod >= 0 && mod < MODULES)) return err('Escolha o módulo.');
        const st = body.status === 'publicado' ? 'publicado' : 'rascunho';
        const pdf = body.pdfId ? await env.DB.prepare('SELECT id, name FROM files WHERE id = ?').bind(String(body.pdfId)).first() : null;
        await env.DB.prepare('INSERT INTO lessons (id, module, title, src, vid, full, minutes, status, pdf_id, pdf_name, author_id, created_at, published_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(uid(), mod, title, v.src, v.vid, v.full, parseInt(body.minutes, 10) || null, st, pdf?.id || '', pdf?.name || '', u.id, now(), st === 'publicado' ? now() : '').run();
        return json({ ok: true });
      }
      const l = seg[1] && (await env.DB.prepare('SELECT * FROM lessons WHERE id = ?').bind(seg[1]).first());
      if (!l) return err('Aula não encontrada.', 404);
      if (!isAdmin && l.author_id !== u.id) return err('Só o autor ou o admin mexem nesta aula.', 403);
      if (method === 'PUT') {
        const st = body.status === 'publicado' ? 'publicado' : 'rascunho';
        await env.DB.prepare('UPDATE lessons SET status = ?, published_at = CASE WHEN ? = \'publicado\' AND published_at = \'\' THEN ? ELSE published_at END WHERE id = ?').bind(st, st, now(), l.id).run();
        return json({ ok: true });
      }
      if (method === 'DELETE') {
        await env.DB.batch([
          env.DB.prepare('DELETE FROM lessons WHERE id = ?').bind(l.id),
          env.DB.prepare('DELETE FROM progress WHERE lesson_id = ?').bind(l.id),
        ]);
        return json({ ok: true });
      }
    }

    /* arquivos (envio) */
    if (path === 'files' && method === 'POST') {
      if (!isStaff) return err('Sem permissão.', 403);
      const buf = await req.arrayBuffer();
      if (!buf.byteLength) return err('Arquivo vazio.');
      if (buf.byteLength > MAX_FILE) return err('O arquivo passa de 1,9 MB. Diminua e tente de novo.');
      const head = String.fromCharCode(...new Uint8Array(buf.slice(0, 12)));
      const mime = head.startsWith('%PDF-') ? 'application/pdf' : head.startsWith('\xff\xd8\xff') ? 'image/jpeg'
        : head.startsWith('\x89PNG') ? 'image/png' : head.startsWith('RIFF') && head.slice(8) === 'WEBP' ? 'image/webp' : '';
      if (!mime || (mime !== 'application/pdf' && !isAdmin)) return err(isAdmin ? 'Envie um PDF ou uma foto (JPG, PNG ou WebP).' : 'Envie um arquivo PDF.');
      const name = clip(decodeURIComponent(req.headers.get('x-file-name') || 'arquivo.pdf'), 120) || 'arquivo.pdf';
      const pub = isAdmin && url.searchParams.get('public') === '1' ? 1 : 0;
      const id = uid();
      await env.DB.prepare('INSERT INTO files (id, name, mime, size, data, public, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(id, name, mime, buf.byteLength, buf, pub, now()).run();
      return json({ ok: true, id, name });
    }

    /* progresso do aluno */
    if (seg[0] === 'progress' && seg[1] && method === 'POST') {
      if (!activeStudent) return err('Seu acesso ainda não foi liberado.', 403);
      const st = body.state === 'visto' ? 'visto' : 'andamento';
      const l = await env.DB.prepare("SELECT id FROM lessons WHERE id = ? AND status = 'publicado'").bind(seg[1]).first();
      if (!l) return err('Aula não encontrada.', 404);
      if (st === 'andamento') await env.DB.prepare('INSERT OR IGNORE INTO progress (user_id, lesson_id, state, at) VALUES (?, ?, ?, ?)').bind(u.id, l.id, st, now()).run();
      else await env.DB.prepare('INSERT INTO progress (user_id, lesson_id, state, at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, lesson_id) DO UPDATE SET state = excluded.state, at = excluded.at').bind(u.id, l.id, st, now()).run();
      return json({ ok: true });
    }

    /* aulões ao vivo */
    if (seg[0] === 'lives') {
      if (!isStaff) return err('Sem permissão.', 403);
      if (method === 'POST') {
        const mod = parseInt(body.module, 10), date = clip(body.date, 10), time = clip(body.time, 5), link = clip(body.link, 300);
        if (!(mod >= 0 && mod < MODULES) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return err('Escolha o módulo, a data e o horário.');
        if (link && !/^https:\/\//.test(link)) return err('O link da transmissão precisa começar com https://');
        await env.DB.prepare('INSERT INTO lives (id, module, date, time, link, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(uid(), mod, date, time, link, now()).run();
        return json({ ok: true });
      }
      if (method === 'DELETE' && seg[1]) { await env.DB.prepare('DELETE FROM lives WHERE id = ?').bind(seg[1]).run(); return json({ ok: true }); }
    }

    /* dúvidas */
    if (seg[0] === 'questions') {
      if (method === 'POST' && !seg[1]) {
        if (!activeStudent) return err('Seu acesso ainda não foi liberado.', 403);
        const text = clip(body.text, 2000);
        if (text.length < 5) return err('Escreva sua dúvida.');
        const l = await env.DB.prepare("SELECT id FROM lessons WHERE id = ? AND status = 'publicado'").bind(String(body.lessonId || '')).first();
        if (!l) return err('Aula não encontrada.', 404);
        await env.DB.prepare('INSERT INTO questions (id, user_id, lesson_id, text, created_at) VALUES (?, ?, ?, ?, ?)').bind(uid(), u.id, l.id, text, now()).run();
        return json({ ok: true });
      }
      if (method === 'POST' && seg[2] === 'answer') {
        if (!isStaff) return err('Sem permissão.', 403);
        const a = clip(body.answer, 4000);
        if (!a) return err('Escreva a resposta.');
        await env.DB.prepare('UPDATE questions SET answer = ?, answered_at = ? WHERE id = ?').bind(a, now(), seg[1]).run();
        return json({ ok: true });
      }
    }

    /* feedback */
    if (seg[0] === 'feedback') {
      if (method === 'POST' && !seg[1]) {
        if (!activeStudent) return err('Seu acesso ainda não foi liberado.', 403);
        const stars = parseInt(body.stars, 10), text = clip(body.text, 600), city = clip(body.city, 60);
        if (!(stars >= 1 && stars <= 5)) return err('Escolha de 1 a 5 estrelas.');
        if (text.length < 5) return err('Escreva o seu relato.');
        const old = await env.DB.prepare('SELECT id FROM feedback WHERE user_id = ?').bind(u.id).first();
        if (old) await env.DB.prepare('UPDATE feedback SET stars = ?, text = ?, city = ?, wall = 0 WHERE id = ?').bind(stars, text, city, old.id).run();
        else await env.DB.prepare('INSERT INTO feedback (id, user_id, name, city, stars, text, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(uid(), u.id, u.name.split(' ')[0], city, stars, text, now()).run();
        return json({ ok: true });
      }
      if (method === 'PUT' && seg[1]) {
        if (!isAdmin) return err('Sem permissão.', 403);
        if ('wall' in body) await env.DB.prepare('UPDATE feedback SET wall = ? WHERE id = ?').bind(body.wall ? 1 : 0, seg[1]).run();
        if ('reply' in body) await env.DB.prepare('UPDATE feedback SET reply = ? WHERE id = ?').bind(clip(body.reply, 600), seg[1]).run();
        return json({ ok: true });
      }
      if (method === 'DELETE' && seg[1]) {
        if (!isAdmin) return err('Sem permissão.', 403);
        await env.DB.prepare('DELETE FROM feedback WHERE id = ?').bind(seg[1]).run();
        return json({ ok: true });
      }
    }

    /* ----- só admin ----- */
    if (!isAdmin) return err('Sem permissão.', 403);

    if (path === 'leads.csv' && method === 'GET') {
      const { results } = await env.DB.prepare('SELECT * FROM leads ORDER BY created_at DESC').all();
      const cell = (v) => { let t = String(v ?? ''); if (/^[=+\-@]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
      const rows = [['Nome', 'WhatsApp', 'E-mail', 'Estuda', 'Veio de', 'Data']].concat(
        results.map((l) => [l.name, l.wa, l.email, l.study, l.source, l.created_at.slice(0, 10)]));
      const csv = '\ufeff' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
      return new Response(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="inscritos-gnoske-${today()}.csv"`, 'cache-control': 'no-store' } });
    }
    if (seg[0] === 'leads' && seg[1] && method === 'DELETE') {
      await env.DB.prepare('DELETE FROM leads WHERE id = ?').bind(seg[1]).run();
      return json({ ok: true });
    }

    if (seg[0] === 'users') {
      if (method === 'POST' && !seg[1]) {
        const name = clip(body.name, 80), email = clip(body.email, 190).toLowerCase(), pass = String(body.password || '');
        const role = ['aluno', 'professor', 'admin'].includes(body.role) ? body.role : 'aluno';
        if (name.length < 2 || !emailOk(email)) return err('Preencha o nome e um e-mail válido.');
        if (pass.length < 8) return err('A senha inicial precisa de pelo menos 8 caracteres.');
        if (await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first()) return err('Já existe uma conta com esse e-mail.');
        const { hash, salt } = await hashPass(pass);
        await env.DB.prepare('INSERT INTO users (id, name, email, pass_hash, salt, role, status, seen_at, created_at) VALUES (?, ?, ?, ?, ?, ?, \'ativo\', ?, ?)')
          .bind(uid(), name, email, hash, salt, role, now(), now()).run();
        return json({ ok: true });
      }
      const t = seg[1] && (await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(seg[1]).first());
      if (!t) return err('Pessoa não encontrada.', 404);
      if (method === 'PUT') {
        if (body.role && ['aluno', 'professor', 'admin'].includes(body.role)) {
          if (t.id === u.id && body.role !== 'admin') return err('Você não pode tirar o seu próprio acesso de admin.');
          await env.DB.prepare('UPDATE users SET role = ? WHERE id = ?').bind(body.role, t.id).run();
        }
        if (body.status && ['ativo', 'pendente', 'bloqueado'].includes(body.status)) {
          if (t.id === u.id) return err('Você não pode mudar a sua própria situação.');
          await env.DB.prepare('UPDATE users SET status = ? WHERE id = ?').bind(body.status, t.id).run();
          if (body.status === 'bloqueado') await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(t.id).run();
        }
        if (body.password) {
          if (String(body.password).length < 8) return err('A senha precisa de pelo menos 8 caracteres.');
          const { hash, salt } = await hashPass(String(body.password));
          await env.DB.batch([
            env.DB.prepare('UPDATE users SET pass_hash = ?, salt = ? WHERE id = ?').bind(hash, salt, t.id),
            env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(t.id),
          ]);
        }
        return json({ ok: true });
      }
      if (method === 'DELETE') {
        if (t.id === u.id) return err('Você não pode apagar a sua própria conta.');
        await env.DB.batch([
          env.DB.prepare('DELETE FROM users WHERE id = ?').bind(t.id),
          env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(t.id),
          env.DB.prepare('DELETE FROM progress WHERE user_id = ?').bind(t.id),
          env.DB.prepare('DELETE FROM questions WHERE user_id = ?').bind(t.id),
          env.DB.prepare('DELETE FROM feedback WHERE user_id = ?').bind(t.id),
        ]);
        return json({ ok: true });
      }
    }

    if (path === 'mail-test' && method === 'POST') {
      const s = await settingsMap(env);
      const e = await sendMail(env, { to: s.notifyEmail, subject: 'Teste do site da Gnoske', text: 'Se você recebeu este e-mail, os avisos de inscrição estão funcionando.' });
      return e ? err(e) : json({ ok: true });
    }

    if (path === 'settings' && method === 'PUT') {
      const allowed = { whatsapp: 15, waMsg: 300, heroTitle: 120, heroText: 300, instagram: 80, tiktok: 80, youtube: 200, signup: 10, group: 200, pdfId: 40, pdfName: 120, maintenance: 1,
        bio: 1500, facts: 200, price: 60, priceNote: 160, buyUrl: 300, owner: 260, contactEmail: 190, photoId: 40, photo2Id: 40, freeTitle: 120, freeVideo: 1500, notifyEmail: 190, waLeadMsg: 300 };
      const stmts = [];
      for (const [k, n] of Object.entries(allowed)) {
        if (!(k in body)) continue;
        let v = clip(body[k], n);
        if (k === 'whatsapp') { v = digits(v); if (v.length < 12) return err('Use DDI 55 + DDD + número, como 5588999999999.'); }
        if (k === 'group' && v && !/^https:\/\/chat\.whatsapp\.com\/[\w-]+$/.test(v)) return err('O link do grupo começa com https://chat.whatsapp.com/');
        if (k === 'youtube' && v && !/^https:\/\//.test(v)) return err('O link do YouTube começa com https://');
        if (k === 'buyUrl' && v && !/^https:\/\//.test(v)) return err('O link de pagamento começa com https://');
        if (k === 'contactEmail' && v && !emailOk(v)) return err('O e-mail de contato parece incompleto.');
        if (k === 'notifyEmail' && v && !emailOk(v)) return err('O e-mail que recebe as inscrições parece incompleto.');
        if (k === 'freeVideo' && v && !parseVideo(v)) return err('Não reconheci o vídeo da aula grátis. Use YouTube, Vimeo, Panda Video ou Bunny.');
        if (k === 'signup' && !['pagos', 'todos'].includes(v)) continue;
        if (k === 'maintenance') v = body[k] ? '1' : '0';
        if (['pdfId', 'photoId', 'photo2Id'].includes(k) && v) {
          const f = await env.DB.prepare('SELECT id FROM files WHERE id = ?').bind(v).first();
          if (!f) return err('Arquivo não encontrado.');
          await env.DB.prepare('UPDATE files SET public = 1 WHERE id = ?').bind(v).run();
        }
        stmts.push(env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, v));
      }
      if (stmts.length) await env.DB.batch(stmts);
      return json({ ok: true });
    }

    return err('Rota não encontrada.', 404);
  } catch (e) {
    console.error('api', path, e && e.stack || e);
    return err('Algo deu errado no servidor. Tente de novo em instantes.', 500);
  }
}
