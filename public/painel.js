/* Painéis da Gnoske Educação: admin, professor e aluno, ligados à API real. */
(() => {
'use strict';
const ROLE = document.body.dataset.role;
const MODS = [['Aprender a estudar','Rotina e foco'],['Ler com estratégia','Leitura'],['Compreender de verdade','Compreensão'],['Dar sentido ao conteúdo','Motivação'],['Praticar para lembrar','Memória'],['Aprender com o erro','Provas'],['Revisar no tempo certo','Revisão'],['Escrever sem travar','Escrita']];
const COURSE = { id: 'logos', name: 'LOGOS', tag: 'Aprender a aprender, em 8 módulos online' };
let S = null, view = 'inicio', lessonId = '', keepScroll = false;
const UI = { q: '', ptab: 'todos', bot: null };

/* ---------- utilidades ---------- */
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const I = (id, c = '') => `<svg class="${c}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const fmt = (d) => { if (!d) return ''; const [y, m, dd] = d.slice(0, 10).split('-'); return `${dd}/${m}`; };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const pil = (p) => MODS[p] || ['Módulo', ''];
const toast = (m) => { const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2600); };
const fone = (w) => { const d = String(w).replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''); return d.length >= 10 ? `(${d.slice(0, 2)}) ${d.slice(2, -4)}-${d.slice(-4)}` : d; };
const waLink = (w) => { const d = String(w).replace(/\D/g, ''); return 'https://wa.me/' + (d.startsWith('55') && d.length >= 12 ? d : '55' + d); };

async function api(method, path, body, file, query = '') {
  const headers = { 'x-gnoske': '1' };
  let payload;
  if (file) { headers['content-type'] = file.type || 'application/pdf'; headers['x-file-name'] = encodeURIComponent(file.name); payload = file; }
  else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch('/api/' + path + query, { method, headers, body: payload, credentials: 'same-origin' });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401) { location.href = '/entrar/?volta=' + encodeURIComponent(location.pathname); throw new Error('Entre na sua conta.'); }
  if (!r.ok) throw new Error(j.error || 'Não deu certo. Tente de novo.');
  return j;
}
async function act(fn, ok) {
  try { await fn(); if (ok) toast(ok); await load(); render(); }
  catch (e) { toast(e.message); }
}

/* ---------- dados ---------- */
async function load() {
  const d = await api('GET', 'state');
  S = {
    me: d.me, seenAt: d.seenAt || '',
    courses: [COURSE],
    lessons: (d.lessons || []).map((l) => ({ id: l.id, p: l.module, title: l.title, src: l.src, vid: l.vid, full: l.full, min: l.minutes, status: l.status, by: l.author || '—', authorId: l.author_id, at: l.created_at, pubAt: l.published_at, pdf: l.pdf_name, pdfId: l.pdf_id })),
    lives: (d.lives || []).map((v) => ({ id: v.id, p: v.module, date: v.date, time: v.time, link: v.link })),
    questions: (d.questions || []).map((q) => ({ id: q.id, student: q.student || S?.me?.name || 'Aluno', lesson: q.lesson_id, text: q.text, answer: q.answer, at: q.created_at, ansAt: q.answered_at })),
    progress: d.progress || {},
    myFeedback: d.myFeedback || null,
    people: d.people || [],
    leads: (d.leads || []).map((l) => ({ id: l.id, name: l.name, wa: l.wa, email: l.email, study: l.study, from: l.source, at: l.created_at })),
    feedback: (d.feedback || []).map((f) => ({ ...f, wall: !!f.wall })),
    settings: { ...(d.settings || {}), maintenance: d.settings?.maintenance === '1' },
    bot: d.bot || { ready: false }, mail: d.mail || { ready: false, error: '' }, enrolled: !!d.enrolled, buyUrl: d.buyUrl || '',
  };
}

/* ---------- vídeo ---------- */
function parseVideo(raw) {
  const s = String(raw || '').trim(); if (!s) return null;
  let url = s; const m = s.match(/src=["']([^"']+)["']/i); if (m) url = m[1];
  let u; try { u = new URL(url.startsWith('http') ? url : 'https://' + url); } catch (e) { return { err: 'Não reconheci esse link. Cole o link do vídeo ou o código de incorporar.' }; }
  const h = u.hostname.replace(/^www\.|^m\./, '');
  const ok = (src, id, full) => id && /^[\w-]+$/.test(id) ? { src, vid: id, full } : { err: 'Achei o site, mas não o código do vídeo. Confira o link.' };
  if (h === 'youtu.be') return ok('youtube', u.pathname.slice(1).split('/')[0]);
  if (/(^|\.)youtube(-nocookie)?\.com$/.test(h)) return ok('youtube', u.searchParams.get('v') || (u.pathname.match(/\/(embed|shorts|live|v)\/([\w-]{6,})/) || [])[2]);
  if (/(^|\.)vimeo\.com$/.test(h)) return ok('vimeo', (u.pathname.match(/(\d{5,})/) || [])[1]);
  if (/(^|\.)pandavideo\.com(\.br)?$/.test(h)) return ok('panda', u.searchParams.get('v'), u.href);
  if (/(^|\.)(mediadelivery\.net|b-cdn\.net)$/.test(h)) return ok('bunny', u.pathname.split('/').filter(Boolean).pop(), u.href);
  return { err: 'Esse site de vídeo ainda não é aceito. Use YouTube, Vimeo, Panda Video ou Bunny.' };
}
const embedUrl = (l) => l.src === 'youtube' ? `https://www.youtube-nocookie.com/embed/${l.vid}?rel=0&modestbranding=1` : l.src === 'vimeo' ? `https://player.vimeo.com/video/${l.vid}` : (/^https:\/\//.test(l.full || '') ? l.full : '');
function player(l) {
  if (!l || !l.vid) return `<div class="player"><div class="pl">${I('play')}</div><div class="meta"><b>${esc(l?.title || 'Sem vídeo ainda')}</b></div></div>`;
  return `<div class="player"><iframe src="${esc(embedUrl(l))}" title="${esc(l.title || 'Vídeo')}" allow="accelerometer; encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy"></iframe></div>`;
}

/* ---------- menus ---------- */
const MENUS = {
  admin: [['inicio','Visão geral','home'],['cursos','Cursos e aulas','book'],['lancar','Lançar vídeo','up'],['inscritos','Inscritos','inbox'],['robo','Robô do WhatsApp','bot'],['pessoas','Pessoas','users'],['aovivo','Ao vivo','live'],['duvidas','Dúvidas','chat'],['feedbacks','Feedbacks','star'],['site','Site e ajustes','gear']],
  professor: [['inicio','Início','home'],['lancar','Nova aula','up'],['aulas','Minhas aulas','book'],['aovivo','Ao vivo','live'],['duvidas','Dúvidas','chat']],
  aluno: [['inicio','Início','home'],['curso','Meu curso','book'],['aovivo','Ao vivo','live'],['avisos','Avisos','bell'],['avaliar','Avaliar','star']],
};
const BNAV = { admin: [['inicio','Início','home'],['cursos','Cursos','book'],['lancar','Lançar','up'],['inscritos','Inscritos','inbox'],['mais','Mais','more']] };
const short = { 'Visão geral': 'Início', 'Cursos e aulas': 'Cursos', 'Lançar vídeo': 'Lançar', 'Minhas aulas': 'Aulas', 'Meu curso': 'Curso', 'Nova aula': 'Nova', 'Ao vivo': 'Ao vivo' };
const pubL = () => S.lessons.filter((l) => l.status === 'publicado');
const novas = () => ROLE === 'aluno' ? pubL().filter((l) => (l.pubAt || l.at) > (S.seenAt || '')) : [];
const counts = () => ({
  inscritos: (S.leads || []).filter((l) => l.at.slice(0, 10) === today()).length,
  duvidas: S.questions.filter((q) => !q.answer).length * (ROLE === 'aluno' ? 0 : 1),
  feedbacks: (S.feedback || []).filter((f) => !f.wall && !f.reply).length,
  pessoas: (S.people || []).filter((p) => p.status === 'pendente').length,
  avisos: novas().length,
});
const roleName = { admin: 'Admin', professor: 'Professor', aluno: 'Aluno' };
function chrome() {
  const c = counts(), nm = S.me.name || 'Você';
  const items = MENUS[ROLE].map(([k, t, ic]) => `<a href="#${k}" ${view === k ? 'aria-current="page"' : ''}>${I(ic)}<span>${t}</span>${c[k] ? `<span class="cnt">${c[k]}</span>` : ''}</a>`).join('');
  const other = S.me.role === 'admin' ? `<div class="hint" style="padding:10px">Ver como: ${['admin','professor','aluno'].filter((r) => r !== ROLE).map((r) => `<a href="/${r}/">${roleName[r]}</a>`).join(' · ')}</div>` : '';
  document.getElementById('side').innerHTML = `<div class="who"><span class="av">${esc(nm[0])}</span><div><b>${esc(nm)}</b><span>${roleName[S.me.role]}</span></div></div><nav class="nav">${items}</nav>${other}`;
  const bn = BNAV[ROLE] || MENUS[ROLE];
  document.getElementById('bnav').innerHTML = bn.map(([k, t, ic]) => `<a href="#${k}" ${view === k || (k === 'mais' && !bn.some((b) => b[0] === view)) ? 'aria-current="page"' : ''}>${I(ic)}<span>${short[t] || t.split(' ')[0]}</span></a>`).join('');
}
const ph = (eb, t, p, a = '') => `<div class="ph"><div><div class="eyebrow">${eb}</div><h1>${t}</h1>${p ? `<p>${p}</p>` : ''}</div>${a}</div>`;
const lessonsOf = (p) => S.lessons.filter((l) => l.p === p);
const EB = { admin: 'Painel do admin', professor: 'Painel do professor', aluno: 'Área do aluno' }[ROLE];

/* ---------- formulário de aula ---------- */
function lessonForm(simple) {
  const opts = MODS.map((p, i) => `<option value="${i}">Módulo ${String(i + 1).padStart(2, '0')} · ${p[0]}</option>`).join('');
  return `<form id="fl" class="grid g2" novalidate>
 <div class="card"><h2>${simple ? 'Dados da aula' : 'Nova aula'}</h2>
 ${simple ? '' : `<label for="fl-c">Curso</label><select id="fl-c"><option value="logos">LOGOS</option></select>`}
 <label for="fl-p">Módulo</label><select id="fl-p">${opts}</select>
 <label for="fl-t">Título da aula</label><input id="fl-t" maxlength="160" placeholder="Ex.: Como revisar sem esquecer" autocomplete="off"><div class="err" id="fl-te"></div>
 <label for="fl-v">Link ou código do vídeo</label><textarea id="fl-v" class="code" rows="3" placeholder="Cole aqui o link do YouTube ou o código de incorporar (<iframe ...>)"></textarea>
 <div class="hint">No YouTube: Compartilhar → Incorporar → Copiar. Ou só o link do vídeo. Aceita YouTube, Vimeo, Panda Video e Bunny. Dica: deixe o vídeo como "Não listado" no YouTube.</div><div class="err" id="fl-ve"></div>
 <label for="fl-m">Duração (minutos)</label><input id="fl-m" type="number" inputmode="numeric" min="1" max="240" placeholder="30 a 60">
 <label for="fl-f">Material de apoio (PDF até 1,9 MB, opcional)</label><input id="fl-f" type="file" accept="application/pdf">
 </div>
 <div class="card"><h2>Prévia</h2><div id="fl-prev">${player(null)}</div>
 <div style="display:flex;gap:10px;margin-top:16px;flex-wrap:wrap"><button class="btn ghost" type="submit" data-st="rascunho">Salvar rascunho</button><button class="btn" type="submit" data-st="publicado">Publicar aula</button></div>
 <p class="hint">Ao publicar, a aula aparece em Avisos para os alunos.</p></div>
 </form>`;
}
function bindLessonForm() {
  const f = document.getElementById('fl'); if (!f) return;
  const upd = () => { const r = parseVideo(f.querySelector('#fl-v').value); f.querySelector('#fl-ve').textContent = r?.err || '';
    document.getElementById('fl-prev').innerHTML = player(r && !r.err ? { ...r, title: f.querySelector('#fl-t').value || 'Título da aula' } : null); };
  f.addEventListener('input', (e) => { if (e.target.id === 'fl-v' || e.target.id === 'fl-t') upd(); });
  let st = 'publicado'; f.querySelectorAll('[data-st]').forEach((b) => b.addEventListener('click', () => (st = b.dataset.st)));
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = f.querySelector('#fl-t').value.trim(), raw = f.querySelector('#fl-v').value, r = parseVideo(raw);
    f.querySelector('#fl-te').textContent = t ? '' : 'Escreva o título da aula.';
    f.querySelector('#fl-ve').textContent = !r ? 'Cole o link ou o código do vídeo.' : (r.err || '');
    if (!t || !r || r.err) { (t ? f.querySelector('#fl-v') : f.querySelector('#fl-t')).focus(); return; }
    const btns = f.querySelectorAll('button'); btns.forEach((b) => (b.disabled = true));
    try {
      const pdf = f.querySelector('#fl-f').files[0];
      let pdfId = '';
      if (pdf) pdfId = (await api('POST', 'files', undefined, pdf)).id;
      await api('POST', 'lessons', { module: +f.querySelector('#fl-p').value, title: t, video: raw, minutes: +f.querySelector('#fl-m').value || null, status: st, pdfId });
      toast(st === 'publicado' ? 'Aula publicada.' : 'Rascunho salvo.');
      await load(); location.hash = ROLE === 'admin' ? '#cursos' : '#aulas'; render();
    } catch (er) { toast(er.message); btns.forEach((b) => (b.disabled = false)); }
  });
}

/* ---------- ADMIN ---------- */
const A = {
  inicio() {
    const al = S.people.filter((p) => p.role === 'aluno'), pub = pubL(), c = counts();
    const k = [['users','Alunos',al.length,`${c.pessoas} esperando liberação`],['book','Aulas no ar',pub.length,`${S.lessons.length - pub.length} em rascunho`],['chat','Dúvidas',S.questions.length,`${S.questions.filter((q) => !q.answer).length} sem resposta`],['inbox','Inscritos',S.leads.length,`${c.inscritos} hoje`]];
    const nx = S.lives[0];
    return ph(EB, 'Visão geral', 'Tudo o que acontece no site e na plataforma, num lugar só.', `<a class="btn" href="#lancar">${I('plus')}Lançar vídeo</a>`) +
      `${S.settings.maintenance ? `<div class="note" style="margin-bottom:14px"><span class="ic">${I('gear')}</span><div><b>O site está em manutenção.</b> Visitantes veem um aviso. <a href="#site">Mudar em Site e ajustes</a>.</div></div>` : ''}
  <div class="grid g4">${k.map(([ic, l, v, s]) => `<div class="card kpi"><div class="l"><span class="ic">${I(ic)}</span>${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`).join('')}</div>
  <div class="grid g2" style="margin-top:14px"><div class="card"><h2>Últimas aulas</h2>${S.lessons.slice().sort((a, b) => b.at.localeCompare(a.at)).slice(0, 4).map((l) => `<div class="row"><span class="ic">${I('play')}</span><div class="grow"><div class="t">${esc(l.title)}</div><div class="d">Módulo ${l.p + 1} · ${pil(l.p)[0]} · ${esc(l.by)} · ${fmt(l.at)}</div></div><span class="chip ${l.status === 'publicado' ? 'ok' : ''}">${l.status === 'publicado' ? 'No ar' : 'Rascunho'}</span></div>`).join('') || '<p class="empty">Nenhuma aula ainda. Comece em Lançar vídeo.</p>'}</div>
  <div class="card"><h2>Próximo aulão ao vivo</h2>${nx ? `<div class="row"><span class="ic">${I('live')}</span><div class="grow"><div class="t">Módulo ${nx.p + 1} · ${pil(nx.p)[0]}</div><div class="d">${fmt(nx.date)} às ${esc(nx.time)}</div></div><a class="btn sm ghost" href="#aovivo">Ver</a></div>` : '<p class="empty">Nenhum aulão marcado.</p>'}
  <h2 style="margin-top:14px">Precisa de você</h2>
  <div class="row"><span class="ic">${I('users')}</span><div class="grow">${c.pessoas} pessoa(s) esperando liberação</div><a class="btn sm ghost" href="#pessoas">Abrir</a></div>
  <div class="row"><span class="ic">${I('star')}</span><div class="grow">${c.feedbacks} feedback(s) para olhar</div><a class="btn sm ghost" href="#feedbacks">Abrir</a></div>
  <div class="row"><span class="ic">${I('chat')}</span><div class="grow">${S.questions.filter((q) => !q.answer).length} dúvida(s) sem resposta</div><a class="btn sm ghost" href="#duvidas">Abrir</a></div></div></div>`;
  },
  cursos() {
    return ph(EB, 'Cursos e aulas', 'O curso LOGOS tem 8 módulos, e cada módulo as suas aulas.', `<a class="btn" href="#lancar">${I('plus')}Nova aula</a>`) +
      `<div class="card" style="margin-bottom:14px;background:var(--navy);border-color:var(--navy);color:#fff;display:flex;gap:16px;align-items:center;flex-wrap:wrap"><img src="/logos-logo-branco.png" alt="LOGOS" style="height:40px;width:auto"><div style="flex:1"><div style="font-weight:600">${esc(COURSE.tag)}</div><div style="font-size:13px;color:#C9D3E1">${S.lessons.length} aulas · ${pubL().length} no ar</div></div></div>
  ${MODS.map((p, i) => { const ls = lessonsOf(i); return `<details class="acc" ${ls.length ? 'open' : ''}><summary><span class="n">0${i + 1}</span><div style="flex:1"><b>${p[0]}</b><div class="gk">Tema: ${p[1]}</div></div><span class="chip">${ls.length} aula${ls.length === 1 ? '' : 's'}</span></summary><div class="in">${ls.length ? ls.map(lessonRow).join('') : '<p class="empty">Nenhuma aula neste módulo ainda.</p>'}</div></details>`; }).join('')}`;
  },
  lancar() { return ph(EB, 'Lançar vídeo', 'Cole o link ou o código do YouTube. O vídeo aparece na hora.') + lessonForm(false); },
  pessoas() {
    const tab = UI.ptab, list = S.people.filter((p) => tab === 'todos' || (tab === 'pendente' ? p.status === 'pendente' : p.role === tab));
    return ph(EB, 'Pessoas', 'Quem entra na plataforma e o que cada um pode fazer.', `<button class="btn" id="add-p">${I('plus')}Adicionar pessoa</button>`) +
      `<div class="tabs" role="group" aria-label="Filtrar">${[['todos','Todos'],['pendente','Esperando'],['aluno','Alunos'],['professor','Professores'],['admin','Admins']].map(([k, t]) => `<button data-ptab="${k}" aria-pressed="${tab === k}">${t}</button>`).join('')}</div>
  <div class="card"><table class="stack"><thead><tr><th>Nome</th><th>E-mail</th><th>Papel</th><th>Situação</th><th></th></tr></thead><tbody>${list.map((p) => `<tr><td data-l="Nome"><b>${esc(p.name)}</b></td><td data-l="E-mail">${esc(p.email)}</td><td data-l="Papel"><select data-role-of="${p.id}" aria-label="Papel de ${esc(p.name)}" ${p.id === S.me.id ? 'disabled' : ''}>${['aluno','professor','admin'].map((r) => `<option value="${r}" ${p.role === r ? 'selected' : ''}>${roleName[r]}</option>`).join('')}</select></td><td data-l="Situação"><span class="chip ${p.status === 'ativo' ? 'ok' : 'warn'}">${p.status === 'ativo' ? 'Ativo' : p.status === 'pendente' ? 'Esperando liberação' : 'Bloqueado'}</span></td><td style="white-space:nowrap">${p.id === S.me.id ? '<span class="hint">Você</span>' : `${p.status !== 'ativo' ? `<button class="btn sm" data-st-of="${p.id}" data-v="ativo">Liberar</button> ` : `<button class="btn sm ghost" data-st-of="${p.id}" data-v="bloqueado">Bloquear</button> `}<button class="btn sm ghost" data-pass-of="${p.id}">Nova senha</button> <button class="btn sm danger" data-del-user="${p.id}">Apagar</button>`}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">Ninguém aqui ainda.</td></tr>'}</tbody></table>
  <p class="hint">Alunos que criam conta sozinhos ficam "Esperando liberação" até você liberar (mude isso em Site e ajustes). Para pôr alguém como professor, troque o papel aqui.</p></div>`;
  },
  aovivo() { return ph(EB, 'Ao vivo', 'O aulão ao vivo para tirar as dúvidas dos alunos.') + liveForm() + liveList(); },
  duvidas() { return P.duvidas(); },
  feedbacks() {
    return ph(EB, 'Feedbacks', 'Os relatos dos alunos. Escolha o que aparece no mural do site.') + (S.feedback.length ? `<div class="grid g2">${S.feedback.map((f) => `<div class="card"><div style="display:flex;gap:2px" aria-label="${f.stars} de 5 estrelas">${[1,2,3,4,5].map((k) => `<svg width="16" height="16" style="color:${k <= f.stars ? '#DDBF78' : '#C3CDDA'}" aria-hidden="true"><use href="#i-star"/></svg>`).join('')}</div><p style="margin:10px 0">"${esc(f.text)}"</p><div class="d" style="color:var(--mu);font-size:13px">${esc(f.name)}${f.city ? ' · ' + esc(f.city) : ''}</div>
  <div class="row" style="border:0;padding-bottom:0"><span class="grow">Mostrar no mural</span><button class="sw" role="switch" aria-checked="${f.wall}" aria-label="Mostrar no mural" data-wall="${f.id}"></button></div>
  <label for="r-${f.id}">Resposta do Sammy</label><textarea id="r-${f.id}" rows="2" maxlength="600" data-reply="${f.id}">${esc(f.reply)}</textarea><div style="margin-top:8px"><button class="btn sm danger" data-del-fb="${f.id}">Apagar relato</button></div></div>`).join('')}</div>` : `<div class="card"><p class="empty">Nenhum relato ainda. Os alunos enviam pela aba Avaliar da área do aluno.</p></div>`);
  },
  mais() { return ph(EB, 'Todas as seções', '') + `<div class="tiles">${MENUS.admin.map(([k, t, ic]) => `<a href="#${k}"><span class="ic">${I(ic)}</span>${t}</a>`).join('')}</div>`; },
  inscritos() {
    const q = UI.q.toLowerCase(), L = S.leads.filter((l) => !q || [l.name, l.wa, l.email, l.study].join(' ').toLowerCase().includes(q));
    return ph(EB, 'Inscritos', `Quem fez a inscrição grátis, a inscrição no curso ou falou com o robô do WhatsApp. ${S.leads.length} contato${S.leads.length === 1 ? '' : 's'} no total.`, `<div style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn" href="/api/leads.csv" download>Baixar planilha</a><button class="btn ghost" id="copy-leads">Copiar lista</button></div>`) +
      `<div class="card" style="margin-bottom:12px"><label for="lq" style="margin-top:0">Buscar</label><input id="lq" value="${esc(UI.q)}" placeholder="Nome, telefone, e-mail ou o que estuda"></div>
 <div class="card"><table class="stack"><thead><tr><th>Nome</th><th>WhatsApp</th><th>E-mail</th><th>Estuda</th><th>Veio de</th><th>Data</th><th></th></tr></thead><tbody>${L.map((l) => `<tr><td data-l="Nome"><b>${esc(l.name)}</b></td><td data-l="WhatsApp">${esc(fone(l.wa))}</td><td data-l="E-mail">${esc(l.email) || '—'}</td><td data-l="Estuda">${esc(l.study) || '—'}</td><td data-l="Veio de"><span class="chip ${l.from === 'Site' ? '' : 'ok'}">${esc(l.from)}</span></td><td data-l="Data">${fmt(l.at)}</td><td style="white-space:nowrap"><a class="btn sm ghost" target="_blank" rel="noopener" href="${esc(waLink(l.wa))}">Chamar</a> <button class="btn sm danger" data-dlead="${l.id}">Apagar</button></td></tr>`).join('') || '<tr><td colspan="7" class="empty">Nenhum contato ainda.</td></tr>'}</tbody></table>
 <p class="hint">"Baixar planilha" baixa um arquivo que abre no Excel e no Google Planilhas. "Copiar lista" copia para colar direto numa planilha.</p></div>`;
  },
  robo() {
    const s = S.settings, B = UI.bot || (UI.bot = { step: 0, msgs: [['bot', 'Oi! Aqui é a Gnoske Educação. Quer receber o PDF grátis com os erros que podem estar travando o seu estudo? Responda SIM para começar.']], data: {} });
    return ph(EB, 'Robô do WhatsApp', 'Ele conversa com quem chama no WhatsApp, pega os dados, salva em Inscritos e manda o PDF e o link do grupo.') +
      `<div class="grid g2"><div class="card"><h2>Situação</h2>
 <div class="row"><span class="ic">${I(S.bot.ready ? 'check' : 'gear')}</span><div class="grow"><div class="t">${S.bot.ready ? 'Robô ligado ao WhatsApp' : 'Robô ainda não ligado'}</div><div class="d">${S.bot.ready ? 'As conversas chegam sozinhas e os contatos vão para Inscritos.' : 'Enquanto isso, quem se inscreve no site toca num botão que abre o seu WhatsApp com a mensagem pronta e o nome da pessoa. Para o robô responder sozinho, falta ligar a API oficial da Meta.'}</div></div></div>
 <h2 style="margin-top:14px">Como a conversa funciona</h2>
 <div class="row"><span class="ic">1</span><div class="grow">A pessoa manda "SIM" ou "PDF" para o número do robô.</div></div>
 <div class="row"><span class="ic">2</span><div class="grow">O robô pergunta o nome, o que a pessoa estuda e o e-mail (opcional).</div></div>
 <div class="row"><span class="ic">3</span><div class="grow">Os dados vão sozinhos para <a href="#inscritos">Inscritos</a>, com a data e a origem.</div></div>
 <div class="row"><span class="ic">4</span><div class="grow">O robô manda a aula grátis, o PDF e o link do grupo.</div></div>
 <div class="row"><span class="ic">5</span><div class="grow">Quem já se inscreveu no site é chamado pelo nome e recebe tudo sem responder de novo.</div></div>
 <p class="hint">${s.group ? 'Link do grupo configurado.' : 'Falta o link de convite do grupo: coloque em <a href="#site">Site e ajustes</a>.'} ${s.pdfId ? 'PDF configurado.' : 'Falta o PDF grátis: envie em Site e ajustes.'}</p></div>
 <div class="card"><div class="wahead"><span class="av">G</span><div><b>Gnoske Educação</b><div style="font-size:12px;opacity:.85">Teste da conversa: nada é salvo aqui</div></div></div>
 <div class="phone" id="chat" aria-live="polite">${B.msgs.map(([w, t]) => `<div class="msg ${w}">${esc(t)}</div>`).join('')}</div>
 <form class="chatbar" id="fbot" novalidate><label for="bot-in" style="position:absolute;left:-9999px">Mensagem</label><input id="bot-in" autocomplete="off" placeholder="Escreva uma mensagem"><button class="btn" type="submit">Enviar</button></form>
 <button class="btn sm ghost" id="bot-reset" style="margin-top:8px">Recomeçar teste</button></div></div>`;
  },
  site() {
    const s = S.settings;
    return ph(EB, 'Site e ajustes', 'Textos, contato e o funcionamento do site.') +
      `<form id="fs" class="grid g2" novalidate><div class="card"><h2>Página inicial</h2>
  <label for="s-ht">Título principal (vazio = "Aprenda a aprender.")</label><input id="s-ht" maxlength="120" value="${esc(s.heroTitle)}">
  <label for="s-hx">Texto abaixo do título (vazio = texto padrão)</label><textarea id="s-hx" rows="3" maxlength="300">${esc(s.heroText)}</textarea>
  <h2 style="margin-top:20px">Quem é o Sammy</h2>
  <label for="s-bio">História (vazio = a seção não aparece no site)</label><textarea id="s-bio" rows="5" maxlength="1500" placeholder="Como começou, por que criou a LOGOS...">${esc(s.bio)}</textarea>
  <label for="s-fc">Destaques, separados por vírgula (até 4)</label><input id="s-fc" maxlength="200" value="${esc(s.facts)}" placeholder="Cidade, anos de experiência, formação">
  ${photoField('s-f1', 'Foto de rosto (topo do site)', s.photoId)}
  ${photoField('s-f2', 'Foto em ação (Quem é o Sammy)', s.photo2Id)}
  <h2 style="margin-top:20px">Preço e compra</h2>
  <label for="s-pr">Preço (vazio = "o valor é passado no WhatsApp")</label><input id="s-pr" maxlength="60" value="${esc(s.price)}" placeholder="Ex.: R$ 000 no Pix">
  <label for="s-pn">Detalhe do preço (opcional)</label><input id="s-pn" maxlength="160" value="${esc(s.priceNote)}" placeholder="Ex.: ou parcelado no cartão">
  <label for="s-bu">Link de pagamento (Asaas, Mercado Pago, Kiwify...)</label><input id="s-bu" maxlength="300" value="${esc(s.buyUrl)}" placeholder="https://"><div class="hint">Com o link, ele aparece no fim da inscrição completa. Depois do pagamento, libere a pessoa em Pessoas.</div>
  <h2 style="margin-top:20px">Contato e redes</h2>
  <label for="s-wa">WhatsApp (com DDI e DDD, só números)</label><input id="s-wa" inputmode="numeric" value="${esc(s.whatsapp)}"><div class="err" id="s-wae"></div>
  <label for="s-wm">Mensagem pronta do WhatsApp</label><textarea id="s-wm" rows="2" maxlength="300">${esc(s.waMsg)}</textarea>
  <label for="s-ig">Instagram (@)</label><input id="s-ig" value="${esc(s.instagram)}" placeholder="@gnoske">
  <label for="s-tk">TikTok (@)</label><input id="s-tk" value="${esc(s.tiktok)}">
  <label for="s-yt">YouTube (link do canal)</label><input id="s-yt" value="${esc(s.youtube)}" placeholder="https://youtube.com/@...">
  <label for="s-em">E-mail de contato (opcional)</label><input id="s-em" type="email" maxlength="190" value="${esc(s.contactEmail)}">
  <label for="s-ow">Responsável: nome, CPF ou CNPJ e endereço</label><input id="s-ow" maxlength="260" value="${esc(s.owner)}"><div class="hint">É público: aparece no rodapé, nos Termos e na Privacidade. Site que vende precisa mostrar esses dados (Decreto 7.962/2013).</div>
  <h2 style="margin-top:20px">Aula grátis, PDF e grupo</h2>
  <label for="s-ft">Título da aula grátis</label><input id="s-ft" maxlength="120" value="${esc(s.freeTitle)}" placeholder="Ex.: Por que você esquece o que estuda">
  <label for="s-fv">Link do vídeo da aula grátis</label><input id="s-fv" maxlength="1500" value="${esc(s.freeVideo)}" placeholder="https://youtu.be/..."><div class="hint">YouTube, Vimeo, Panda Video ou Bunny. Aparece no site logo depois da inscrição grátis.</div>
  <label for="s-lm">Mensagem que a pessoa manda no WhatsApp depois de se inscrever</label><textarea id="s-lm" rows="2" maxlength="300" placeholder="Oi, Sammy! Eu sou {nome} e acabei de fazer a inscrição grátis no site da Gnoske.">${esc(s.waLeadMsg)}</textarea><div class="hint">Escreva {nome} onde deve entrar o nome da pessoa. Vazio usa a mensagem acima.</div>
  <label for="s-gr">Link de convite do grupo do WhatsApp</label><input id="s-gr" value="${esc(s.group)}" placeholder="https://chat.whatsapp.com/..."><div class="err" id="s-gre"></div>
  <label for="s-pdf">PDF grátis (até 1,9 MB)</label><input id="s-pdf" type="file" accept="application/pdf"><div class="hint">Arquivo atual: ${s.pdfId ? `<a href="/api/files/${esc(s.pdfId)}" target="_blank" rel="noopener">${esc(s.pdfName || 'PDF')}</a>` : 'nenhum'}</div></div>
  <div class="card"><h2>Avisos de inscrição por e-mail</h2>
  <label for="s-ne">E-mail do professor que recebe as inscrições</label><input id="s-ne" type="email" maxlength="190" value="${esc(s.notifyEmail)}">
  <div class="hint">${!S.mail.ready ? 'Falta ligar o serviço de e-mail (chave RESEND_API_KEY no Cloudflare). Enquanto isso, os dados ficam guardados em <a href="#inscritos">Inscritos</a>.' : S.mail.error ? 'O último envio falhou: ' + esc(S.mail.error) : 'Serviço de e-mail ligado. Cada inscrição completa chega neste endereço.'}</div>
  ${S.mail.ready && s.notifyEmail ? '<button type="button" class="btn sm ghost" id="mail-test" style="margin:10px 0 0">Enviar e-mail de teste</button>' : ''}
  <h2 style="margin-top:20px">Funcionamento</h2>
  <div class="row"><div class="grow"><div class="t">Site em manutenção</div><div class="d">Visitantes veem um aviso; quem entra pelos painéis continua usando.</div></div><button type="button" class="sw" role="switch" id="s-mt" aria-checked="${s.maintenance}" aria-label="Site em manutenção"></button></div>
  <label for="s-su">Quem cria conta de aluno</label><select id="s-su"><option value="pagos" ${s.signup !== 'todos' ? 'selected' : ''}>Qualquer pessoa cria, e você libera quem pagou</option><option value="todos" ${s.signup === 'todos' ? 'selected' : ''}>Qualquer pessoa cria e já entra (aula aberta)</option></select>
  <h2 style="margin-top:20px">Teste do botão</h2><p class="hint" style="margin-top:0">Abre o WhatsApp com a mensagem pronta:</p><a class="btn gold" id="s-try" target="_blank" rel="noopener" href="#">Testar o botão do WhatsApp</a>
  <div style="display:flex;gap:10px;margin-top:22px;flex-wrap:wrap"><button class="btn" type="submit">Salvar ajustes</button></div></div></form>`;
  },
};
const photoField = (id, label, cur) => `<label for="${id}">${label}</label>${cur ? `<img src="/api/files/${esc(cur)}" alt="Foto atual" style="display:block;height:96px;border-radius:12px;margin-bottom:8px">` : ''}<input id="${id}" type="file" accept="image/*">${cur ? `<label style="display:flex;gap:8px;align-items:center;font-weight:400;margin-top:8px"><input type="checkbox" id="${id}-x" style="width:22px;min-height:22px;flex:none">Tirar esta foto do site</label>` : ''}`;
// Diminui a foto do celular antes de enviar (e tira dados como a localização).
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const im = new Image(); im.src = url;
    await im.decode().catch(() => { throw new Error('Não consegui abrir essa foto. Tente uma em JPG ou PNG.'); });
    const k = Math.min(1, 1400 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
    const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.84));
    return new File([b], 'foto.jpg', { type: 'image/jpeg' });
  } finally { URL.revokeObjectURL(url); }
}
function lessonRow(l) {
  const canEdit = S.me.role === 'admin' || l.authorId === S.me.id;
  return `<div class="row"><span class="ic">${I('play')}</span><div class="grow"><div class="t">${esc(l.title)}</div><div class="d">${{ youtube: 'YouTube', vimeo: 'Vimeo', panda: 'Panda Video', bunny: 'Bunny' }[l.src] || ''} · ${l.min ? l.min + ' min · ' : ''}${esc(l.by)}${l.pdf ? ' · PDF anexado' : ''}</div></div>${canEdit ? `<button class="sw" role="switch" aria-checked="${l.status === 'publicado'}" aria-label="Aula no ar" data-pub="${l.id}"></button><button class="btn sm danger" data-del="${l.id}">Apagar</button>` : `<span class="chip ${l.status === 'publicado' ? 'ok' : ''}">${l.status === 'publicado' ? 'No ar' : 'Rascunho'}</span>`}</div>`;
}
function botReply(txt) {
  const B = UI.bot, s = S.settings, t = txt.trim(); B.msgs.push(['me', t]);
  const say = (m) => B.msgs.push(['bot', m]);
  if (B.step === 0 || B.step === 4) { if (/^s(im)?$|pdf|quero/i.test(t)) { say('Ótimo! Qual é o seu nome?'); B.step = 1; } else say('Para receber o PDF, responda SIM. Se for outro assunto, o Sammy te responde pessoalmente por aqui.'); }
  else if (B.step === 1) { if (t.length < 2) return say('Pode me dizer seu nome?'); B.data.name = t; say(`Prazer, ${t.split(' ')[0]}! O que você estuda hoje? (escola, faculdade, ENEM, concurso...)`); B.step = 2; }
  else if (B.step === 2) { B.data.study = t; say('Anotado. Qual é o seu e-mail? Se preferir não dizer, responda PULAR.'); B.step = 3; }
  else if (B.step === 3) { if (!/^pular$/i.test(t) && !/.+@.+\..+/.test(t)) return say('Esse e-mail parece incompleto. Escreva de novo ou responda PULAR.');
    say(s.pdfId ? 'Prontinho! Aqui está o seu PDF. (no WhatsApp de verdade, o arquivo vai junto)' : 'Prontinho! O PDF chega aqui assim que estiver pronto.');
    if (s.freeVideo) say('Esta é a sua aula grátis: ' + s.freeVideo);
    say(s.group ? `E este é o link para entrar no grupo da LOGOS: ${s.group}` : 'O link do grupo da LOGOS chega aqui assim que estiver pronto.'); B.step = 4; }
}
function liveForm() {
  return `<form id="fv" class="card" novalidate style="margin-bottom:14px"><h2>Marcar aulão ao vivo</h2><div class="grid g3">
 <div><label for="v-p">Módulo</label><select id="v-p">${MODS.map((p, i) => `<option value="${i}">Módulo ${i + 1} · ${p[0]}</option>`).join('')}</select></div>
 <div><label for="v-d">Data</label><input id="v-d" type="date" min="${today()}"></div><div><label for="v-t">Horário</label><input id="v-t" type="time" value="19:30"></div></div>
 <label for="v-l">Link da transmissão (YouTube Live ou Google Meet, pode colocar depois)</label><input id="v-l" placeholder="https://youtube.com/live/..." maxlength="300">
 <div class="err" id="v-e"></div><div style="margin-top:14px"><button class="btn" type="submit">${I('plus')}Marcar aulão</button></div>
 <p class="hint">Os alunos veem o aulão na área deles, com o botão para entrar na hora.</p></form>`;
}
function liveList() {
  return `<div class="card"><h2>Aulões marcados</h2>${S.lives.length ? S.lives.map((v) => `<div class="row"><span class="ic">${I('live')}</span><div class="grow"><div class="t">Módulo ${v.p + 1} · ${pil(v.p)[0]}</div><div class="d">${fmt(v.date)} às ${esc(v.time)}${v.link ? ' · com link' : ' · sem link ainda'}</div></div><button class="btn sm danger" data-dlive="${v.id}">Cancelar</button></div>`).join('') : '<p class="empty">Nenhum aulão marcado.</p>'}</div>`;
}

/* ---------- PROFESSOR ---------- */
const P = {
  inicio() {
    const mine = S.lessons.filter((l) => l.authorId === S.me.id), q = S.questions.filter((x) => !x.answer), nx = S.lives[0];
    return ph(EB, `Olá, ${esc(S.me.name.split(' ')[0])}`, 'O que você precisa fazer hoje.', `<a class="btn" href="#lancar">${I('plus')}Nova aula</a>`) +
      `<div class="grid g3"><div class="card kpi"><div class="l"><span class="ic">${I('book')}</span>Suas aulas</div><div class="v">${mine.length}</div><div class="s">${mine.filter((l) => l.status !== 'publicado').length} em rascunho</div></div>
  <div class="card kpi"><div class="l"><span class="ic">${I('chat')}</span>Dúvidas</div><div class="v">${q.length}</div><div class="s">esperando resposta</div></div>
  <div class="card kpi"><div class="l"><span class="ic">${I('live')}</span>Próximo ao vivo</div><div class="v" style="font-size:22px">${nx ? fmt(nx.date) + ' · ' + esc(nx.time) : '—'}</div><div class="s">${nx ? 'Módulo ' + (nx.p + 1) : 'nada marcado'}</div></div></div>
  <div class="card" style="margin-top:14px"><h2>Dúvidas dos alunos</h2>${q.length ? q.map(qa).join('') : '<p class="empty">Nenhuma dúvida esperando.</p>'}</div>`;
  },
  lancar() { return ph(EB, 'Nova aula', 'Três passos: escolha o módulo, dê um título e cole o link do vídeo.') + lessonForm(true); },
  aulas() { const mine = S.lessons.filter((l) => l.authorId === S.me.id).sort((a, b) => b.at.localeCompare(a.at)); return ph(EB, 'Minhas aulas', '') + `<div class="card">${mine.map(lessonRow).join('') || '<p class="empty">Nenhuma aula ainda.</p>'}</div>`; },
  aovivo() { return ph(EB, 'Ao vivo', 'Marque o aulão. Ele aparece na área dos alunos.') + liveForm() + liveList(); },
  duvidas() { return ph(EB, 'Dúvidas', '') + `<div class="card">${S.questions.map(qa).join('') || '<p class="empty">Nenhuma dúvida.</p>'}</div>`; },
};
function qa(q) {
  const l = S.lessons.find((x) => x.id === q.lesson);
  return `<div class="row" style="align-items:flex-start"><span class="av">${esc((q.student || '?')[0])}</span><div class="grow"><div class="t">${esc(q.student)}</div><div class="d">${l ? esc(l.title) : ''} · ${fmt(q.at)}</div><p style="margin:6px 0">${esc(q.text)}</p>${q.answer ? `<div class="chip ok">Respondida</div><p class="d" style="margin:6px 0 0">${esc(q.answer)}</p>` : `<label for="a-${q.id}" style="margin-top:6px">Sua resposta</label><textarea id="a-${q.id}" rows="2" maxlength="4000"></textarea><button class="btn sm" style="margin-top:8px" data-ans="${q.id}">Responder</button>`}</div></div>`;
}

/* ---------- ALUNO ---------- */
const prog = () => S.progress;
const AL = {
  inicio() {
    const s = S.me;
    if (s.status !== 'ativo') return ph(EB, `Olá, ${esc(s.name.split(' ')[0])}`, '') + `<div class="note"><span class="ic">${I('user')}</span><div><b>${S.enrolled ? 'Sua inscrição foi recebida.' : 'Sua conta foi criada.'}</b> ${S.enrolled ? '' : '<a href="/inscricao/">Complete a sua inscrição no curso</a>. '}O acesso às aulas é liberado assim que o pagamento for confirmado. ${S.enrolled && /^https:\/\//.test(S.buyUrl) ? `<a href="${esc(S.buyUrl)}" target="_blank" rel="noopener">Ir para o pagamento</a>. ` : ''}<a href="${esc(waLink(S.settings.whatsapp || ''))}?text=${encodeURIComponent('Oi, Sammy! Criei minha conta na Gnoske e quero liberar o acesso à LOGOS.')}" target="_blank" rel="noopener">Falar com o Sammy no WhatsApp</a>.</div></div>`;
    const pr = prog(), L = pubL(), vis = L.filter((l) => pr[l.id] === 'visto').length, cur = L.find((l) => pr[l.id] === 'andamento') || L.find((l) => !pr[l.id]), nv = novas(), nx = S.lives[0];
    return ph(EB, `Olá, ${esc(s.name.split(' ')[0])}`, `Você já viu ${vis} de ${L.length} aulas da LOGOS.`) +
      (nv.length ? `<a class="note" href="#avisos" style="text-decoration:none;color:inherit;margin-bottom:14px"><span class="ic">${I('bell')}</span><div style="flex:1"><b>${nv.length} aula${nv.length > 1 ? 's' : ''} nova${nv.length > 1 ? 's' : ''}</b><div class="d" style="font-size:13px">${esc(nv[nv.length - 1].title)}</div></div></a>` : '') +
      `<div class="grid g2"><div class="card"><h2>${cur ? 'Continuar de onde parou' : L.length ? 'Tudo visto!' : 'As aulas estão chegando'}</h2>${cur ? `${player(cur)}<div style="margin-top:12px"><div class="d" style="font-size:13px;color:var(--mu)">Módulo ${cur.p + 1} · ${pil(cur.p)[0]}</div><div class="t" style="font:600 17px 'Space Grotesk'">${esc(cur.title)}</div></div><div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap"><button class="btn" data-seen="${cur.id}">${I('check')}Marcar como vista</button><a class="btn ghost" href="#aula-${cur.id}">Abrir a aula</a></div>` : `<p class="empty">${L.length ? 'Você viu todas as aulas publicadas.' : 'Assim que a primeira aula for publicada, ela aparece aqui.'}</p>`}</div>
  <div class="grid" style="align-content:start"><div class="card"><h2>Seu progresso</h2><div class="segs">${MODS.map((_, i) => { const ls = L.filter((l) => l.p === i); const v = ls.filter((l) => pr[l.id] === 'visto').length; return `<i class="${ls.length && v === ls.length ? 'on' : v || ls.some((l) => pr[l.id]) ? 'half' : ''}" title="Módulo ${i + 1}"></i>`; }).join('')}</div><p class="hint">Cada barrinha é um módulo. Dourado: completo.</p></div>
  ${nx ? `<div class="live"><span class="chip" style="background:#E8D3A0;color:var(--ink)">● ${fmt(nx.date)} · ${esc(nx.time)}</span><h3>Aulão ao vivo · Módulo ${nx.p + 1}</h3><p>Traga as suas dúvidas.${nx.link ? '' : ' O link para entrar aparece aqui antes do aulão.'}</p>${nx.link ? `<a class="btn gold" href="${esc(nx.link)}" target="_blank" rel="noopener">Entrar no aulão</a>` : ''}</div>` : ''}</div></div>`;
  },
  curso() {
    const pr = prog();
    return ph(EB, 'Curso LOGOS', 'Aprender a aprender, em 8 módulos online.') + MODS.map((p, i) => {
      const ls = pubL().filter((l) => l.p === i), v = ls.filter((l) => pr[l.id] === 'visto').length;
      return `<details class="acc" ${ls.some((l) => pr[l.id] !== 'visto') ? 'open' : ''}><summary><span class="n">0${i + 1}</span><div style="flex:1"><b>${p[0]}</b><div class="bar" style="margin-top:6px;max-width:220px"><i style="width:${ls.length ? v / ls.length * 100 : 0}%"></i></div></div><span class="chip ${ls.length && v === ls.length ? 'ok' : ''}">${ls.length ? `${v}/${ls.length} vistas` : 'Em breve'}</span></summary><div class="in">${ls.map((l) => { const s = pr[l.id]; return `<div class="row"><span class="ic" style="${s === 'visto' ? 'background:var(--okbg);color:var(--ok)' : ''}">${I(s === 'visto' ? 'check' : 'play')}</span><div class="grow"><div class="t">${esc(l.title)}</div><div class="d">${l.min ? l.min + ' min' : ''}</div></div><span class="chip ${s === 'visto' ? 'ok' : s === 'andamento' ? 'warn' : ''}">${s === 'visto' ? 'Vista' : s === 'andamento' ? 'Em andamento' : 'Pendente'}</span><a class="btn sm ghost" href="#aula-${l.id}">Assistir</a></div>`; }).join('') || '<p class="empty">As aulas deste módulo ainda vão ser liberadas.</p>'}</div></details>`;
    }).join('');
  },
  aula() {
    const l = S.lessons.find((x) => x.id === lessonId); if (!l) return AL.curso();
    if (!prog()[l.id]) { prog()[l.id] = 'andamento'; api('POST', 'progress/' + l.id, { state: 'andamento' }).catch(() => {}); }
    const mine = S.questions.filter((q) => q.lesson === l.id);
    return ph(`Módulo ${l.p + 1} · ${pil(l.p)[0]}`, esc(l.title), '', `<a class="btn ghost" href="#curso">Voltar</a>`) +
      `<div class="grid g2"><div>${player(l)}<div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap">${prog()[l.id] === 'visto' ? `<span class="chip ok">Aula vista</span>` : `<button class="btn" data-seen="${l.id}">${I('check')}Marcar como vista</button>`}${l.pdfId ? `<a class="btn ghost" href="/api/files/${esc(l.pdfId)}" target="_blank" rel="noopener">Baixar o material (PDF)</a>` : ''}</div></div>
  <div><form class="card" id="fq" novalidate><h2>Ficou com dúvida?</h2><label for="q-t">Pergunte ao professor</label><textarea id="q-t" rows="4" maxlength="2000" placeholder="Escreva sua dúvida sobre esta aula"></textarea><div class="err" id="q-e"></div><button class="btn" style="margin-top:10px" type="submit">Enviar dúvida</button></form>
  ${mine.length ? `<div class="card" style="margin-top:14px"><h2>Suas dúvidas</h2>${mine.map((q) => `<div class="row" style="align-items:flex-start"><div class="grow"><p style="margin:0 0 6px">${esc(q.text)}</p>${q.answer ? `<div class="chip ok">Resposta do professor</div><p class="d" style="margin:6px 0 0">${esc(q.answer)}</p>` : '<span class="chip warn">Esperando resposta</span>'}</div></div>`).join('')}</div>` : ''}</div></div>`;
  },
  aovivo() { return ph(EB, 'Ao vivo', 'Os aulões ao vivo da sua turma.') + `<div class="card">${S.lives.map((v) => `<div class="row"><span class="ic">${I('live')}</span><div class="grow"><div class="t">Módulo ${v.p + 1} · ${pil(v.p)[0]}</div><div class="d">${fmt(v.date)} às ${esc(v.time)}</div></div>${v.link ? `<a class="btn sm gold" href="${esc(v.link)}" target="_blank" rel="noopener">Entrar</a>` : '<span class="hint">Link em breve</span>'}</div>`).join('') || '<p class="empty">Nenhum aulão marcado ainda.</p>'}</div>`; },
  avisos() {
    const nv = novas(), ans = S.questions.filter((q) => q.answer);
    if (nv.length) api('POST', 'me/seen', {}).then(() => { S.seenAt = new Date().toISOString(); chrome(); }).catch(() => {});
    return ph(EB, 'Avisos', '') + `<div class="card"><h2>Aulas novas</h2>${nv.length ? nv.map((l) => `<div class="row"><span class="ic">${I('bell')}</span><div class="grow"><div class="t">Aula nova: ${esc(l.title)}</div><div class="d">Módulo ${l.p + 1} · ${fmt(l.pubAt || l.at)}</div></div><a class="btn sm ghost" href="#aula-${l.id}">Assistir</a></div>`).join('') : '<p class="empty">Nenhuma aula nova desde a sua última visita.</p>'}</div>
  <div class="card" style="margin-top:14px"><h2>Respostas às suas dúvidas</h2>${ans.length ? ans.map((q) => `<div class="row"><span class="ic">${I('chat')}</span><div class="grow"><div class="t">${esc(q.text)}</div><div class="d">${esc(q.answer)}</div></div><a class="btn sm ghost" href="#aula-${q.lesson}">Ver aula</a></div>`).join('') : '<p class="empty">Nenhuma resposta ainda.</p>'}</div>`;
  },
  avaliar() {
    const f = S.myFeedback, st = UI.stars || f?.stars || 0;
    return ph(EB, 'Avaliar a LOGOS', 'Conte como o curso está ajudando. O Sammy pode mostrar o seu relato no mural do site.') +
      `<form class="card" id="ffb" novalidate style="max-width:560px"><label style="margin-top:0">Sua nota</label><div class="stars-in" role="group" aria-label="Nota de 1 a 5">${[1,2,3,4,5].map((k) => `<button type="button" data-star="${k}" aria-pressed="${k <= st}" aria-label="${k} estrela${k > 1 ? 's' : ''}">${I('star')}</button>`).join('')}</div>
  <label for="fb-t">Seu relato</label><textarea id="fb-t" rows="4" maxlength="600" placeholder="O que mudou no seu jeito de estudar?">${esc(f?.text || '')}</textarea>
  <label for="fb-c">Sua cidade (opcional)</label><input id="fb-c" maxlength="60" value="${esc(f?.city || '')}">
  <div class="err" id="fb-e"></div><button class="btn" type="submit" style="margin-top:12px">${f ? 'Atualizar relato' : 'Enviar relato'}</button>
  <p class="hint">Aparece só o seu primeiro nome e a cidade.</p></form>`;
  },
};

/* ---------- render e eventos ---------- */
const VIEWS = { admin: A, professor: P, aluno: AL };
const DD = `<div class="dd-foot" aria-label="Faz parte da DD"><span class="dd-mark">DD</span><span>Faz parte da <b>DD</b></span></div>`;
function route() {
  const h = location.hash.slice(1).replace(/^(admin|professor|aluno)-/, '');
  const m = h.match(/^([a-z]+)(?:-(\w+))?$/);
  view = m ? m[1] : 'inicio'; if (view === 'aula') lessonId = m[2] || '';
  if (!VIEWS[ROLE][view]) view = 'inicio';
  render();
}
function render() {
  if (!S) return;
  if (document.getElementById('lq') || document.getElementById('fbot')) keepScroll = true;
  chrome();
  document.getElementById('main').innerHTML = VIEWS[ROLE][view]() + (ROLE === 'aluno' ? DD : '');
  bindLessonForm(); bindSite(); bindLive(); bindExtra();
  if (!keepScroll) scrollTo({ top: 0 }); keepScroll = false;
}
function bindExtra() {
  const q = document.getElementById('lq');
  if (q) q.addEventListener('input', () => { UI.q = q.value; const pos = q.selectionStart; render(); const n = document.getElementById('lq'); n.focus(); n.setSelectionRange(pos, pos); });
  const fb = document.getElementById('fbot');
  if (fb) { const c = document.getElementById('chat'); c.scrollTop = c.scrollHeight; fb.addEventListener('submit', (e) => { e.preventDefault(); const i = document.getElementById('bot-in'); if (!i.value.trim()) return; botReply(i.value); render(); document.getElementById('bot-in').focus(); }); }
}
function bindSite() {
  const f = document.getElementById('fs'); if (!f) return;
  const v = (id) => f.querySelector(id).value;
  const t = f.querySelector('#s-try'); const u = () => (t.href = `https://wa.me/${v('#s-wa').replace(/\D/g, '')}?text=${encodeURIComponent(v('#s-wm'))}`); u(); f.addEventListener('input', u);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const n = v('#s-wa').replace(/\D/g, '');
    f.querySelector('#s-wae').textContent = n.length < 12 ? 'Use DDI 55 + DDD + número, como 5588999999999.' : '';
    const g = v('#s-gr').trim();
    f.querySelector('#s-gre').textContent = g && !/^https:\/\/chat\.whatsapp\.com\/[\w-]+$/.test(g) ? 'O link do grupo começa com https://chat.whatsapp.com/' : '';
    if (n.length < 12 || f.querySelector('#s-gre').textContent) return;
    const body = { heroTitle: v('#s-ht'), heroText: v('#s-hx'), whatsapp: n, waMsg: v('#s-wm'), instagram: v('#s-ig'), tiktok: v('#s-tk'), youtube: v('#s-yt').trim(), signup: v('#s-su'), group: g,
      bio: v('#s-bio'), facts: v('#s-fc'), price: v('#s-pr'), priceNote: v('#s-pn'), buyUrl: v('#s-bu').trim(), contactEmail: v('#s-em').trim(), owner: v('#s-ow'),
      freeTitle: v('#s-ft'), freeVideo: v('#s-fv').trim(), waLeadMsg: v('#s-lm'), notifyEmail: v('#s-ne').trim() };
    await act(async () => {
      const pdf = f.querySelector('#s-pdf').files[0];
      if (pdf) { const r = await api('POST', 'files', undefined, pdf, '?public=1'); body.pdfId = r.id; body.pdfName = r.name; }
      for (const [id, key] of [['#s-f1', 'photoId'], ['#s-f2', 'photo2Id']]) {
        const ft = f.querySelector(id).files[0];
        if (ft) body[key] = (await api('POST', 'files', undefined, await shrink(ft), '?public=1')).id;
        else if (f.querySelector(id + '-x')?.checked) body[key] = '';
      }
      await api('PUT', 'settings', body);
    }, 'Ajustes salvos.');
  });
}
function bindLive() {
  const f = document.getElementById('fv'); if (!f) return;
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const d = f.querySelector('#v-d').value, t = f.querySelector('#v-t').value, l = f.querySelector('#v-l').value.trim();
    if (!d || !t) { f.querySelector('#v-e').textContent = 'Escolha a data e o horário.'; return; }
    if (l && !/^https:\/\//.test(l)) { f.querySelector('#v-e').textContent = 'O link precisa começar com https://'; return; }
    act(() => api('POST', 'lives', { module: +f.querySelector('#v-p').value, date: d, time: t, link: l }), 'Aulão marcado.');
  });
}
function confirmBox(msg, yes, cb) {
  const l = document.getElementById('layer');
  l.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="mt"><div class="card"><h2 id="mt">${msg}</h2><div style="display:flex;gap:10px;justify-content:flex-end;margin-top:16px"><button class="btn ghost" id="m-no">Cancelar</button><button class="btn" style="background:var(--red);border-color:var(--red)" id="m-yes">${yes}</button></div></div></div>`;
  const close = () => (l.innerHTML = ''); l.querySelector('#m-no').onclick = close; l.querySelector('#m-yes').onclick = () => { close(); cb(); }; l.querySelector('#m-no').focus();
}
function formBox(title, fields, submit, onSubmit) {
  const l = document.getElementById('layer');
  l.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="fbx-t"><form class="card" id="fbx" novalidate><h2 id="fbx-t">${title}</h2>${fields}<div class="err" id="fbx-e"></div><div style="display:flex;gap:10px;justify-content:flex-end;margin-top:16px"><button class="btn ghost" type="button" id="fbx-x">Cancelar</button><button class="btn" type="submit">${submit}</button></div></form></div>`;
  l.querySelector('#fbx-x').onclick = () => (l.innerHTML = '');
  const first = l.querySelector('input,select'); if (first) first.focus();
  l.querySelector('#fbx').onsubmit = async (ev) => {
    ev.preventDefault();
    try { await onSubmit(l); l.innerHTML = ''; await load(); render(); }
    catch (er) { l.querySelector('#fbx-e').textContent = er.message; }
  };
}
document.addEventListener('click', (e) => {
  const t = e.target.closest('button,a'); if (!t) return; const d = t.dataset;
  if (d.pub) { const l = S.lessons.find((x) => x.id === d.pub); const st = l.status === 'publicado' ? 'rascunho' : 'publicado'; act(() => api('PUT', 'lessons/' + l.id, { status: st }), st === 'publicado' ? 'Aula no ar.' : 'Aula tirada do ar.'); }
  else if (d.del) confirmBox('Apagar esta aula?', 'Apagar', () => act(() => api('DELETE', 'lessons/' + d.del), 'Aula apagada.'));
  else if (d.dlive) confirmBox('Cancelar este aulão?', 'Cancelar aulão', () => act(() => api('DELETE', 'lives/' + d.dlive), 'Aulão cancelado.'));
  else if (d.ptab) { UI.ptab = d.ptab; render(); }
  else if (d.stOf) act(() => api('PUT', 'users/' + d.stOf, { status: d.v }), d.v === 'ativo' ? 'Acesso liberado.' : 'Pessoa bloqueada.');
  else if (d.delUser) confirmBox('Apagar esta pessoa? Somem também o progresso, as dúvidas e os relatos dela.', 'Apagar', () => act(() => api('DELETE', 'users/' + d.delUser), 'Pessoa apagada.'));
  else if (d.passOf) formBox('Definir nova senha', `<label for="np">Nova senha (mínimo 8 caracteres)</label><input id="np" type="password" autocomplete="new-password" minlength="8"><p class="hint">Passe a senha para a pessoa por um canal seguro. Ela pode trocar depois em "Trocar senha".</p>`, 'Salvar senha', (l) => api('PUT', 'users/' + d.passOf, { password: l.querySelector('#np').value }).then(() => toast('Senha trocada.')));
  else if (d.wall) { const f = S.feedback.find((x) => x.id === d.wall); act(() => api('PUT', 'feedback/' + f.id, { wall: !f.wall }), !f.wall ? 'No mural do site.' : 'Fora do mural.'); }
  else if (d.delFb) confirmBox('Apagar este relato?', 'Apagar', () => act(() => api('DELETE', 'feedback/' + d.delFb), 'Relato apagado.'));
  else if (d.ans) { const el = document.getElementById('a-' + d.ans), v = el.value.trim(); if (!v) return el.focus(); act(() => api('POST', `questions/${d.ans}/answer`, { answer: v }), 'Resposta enviada ao aluno.'); }
  else if (d.seen) act(() => api('POST', 'progress/' + d.seen, { state: 'visto' }), 'Aula marcada como vista.');
  else if (d.star) { UI.stars = +d.star; document.querySelectorAll('[data-star]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.star <= UI.stars)); }
  else if (d.dlead) confirmBox('Apagar este contato?', 'Apagar', () => act(() => api('DELETE', 'leads/' + d.dlead), 'Contato apagado.'));
  else if (t.id === 's-mt') { const nv = !S.settings.maintenance; act(() => api('PUT', 'settings', { maintenance: nv }), nv ? 'Site em manutenção.' : 'Site aberto.'); }
  else if (t.id === 'copy-leads') { const rows = [['Nome','WhatsApp','E-mail','Estuda','Veio de','Data']].concat(S.leads.map((l) => [l.name, l.wa, l.email, l.study, l.from, l.at.slice(0, 10)])); const tsv = rows.map((r) => r.map((x) => String(x ?? '').replace(/[\t\n]/g, ' ')).join('\t')).join('\n'); (navigator.clipboard?.writeText(tsv) || Promise.reject()).then(() => toast('Lista copiada. Cole no Google Planilhas.'), () => toast('Não deu para copiar neste aparelho. Use Baixar planilha.')); }
  else if (t.id === 'mail-test') act(() => api('POST', 'mail-test', {}), 'E-mail enviado. Confira também a caixa de spam.');
  else if (t.id === 'bot-reset') { UI.bot = null; render(); }
  else if (t.id === 'add-p') formBox('Adicionar pessoa', `<label for="p-n">Nome</label><input id="p-n" maxlength="80"><label for="p-e">E-mail</label><input id="p-e" type="email" maxlength="190"><label for="p-r">Papel</label><select id="p-r"><option value="aluno">Aluno</option><option value="professor">Professor</option><option value="admin">Admin</option></select><label for="p-s">Senha inicial (mínimo 8 caracteres)</label><input id="p-s" type="password" autocomplete="new-password"><p class="hint">A pessoa entra com esse e-mail e essa senha, e pode trocar a senha depois.</p>`, 'Adicionar', (l) => api('POST', 'users', { name: l.querySelector('#p-n').value, email: l.querySelector('#p-e').value, role: l.querySelector('#p-r').value, password: l.querySelector('#p-s').value }).then(() => toast('Pessoa adicionada.')));
  else if (t.id === 'pw') formBox('Trocar sua senha', `<label for="pw-c">Senha atual</label><input id="pw-c" type="password" autocomplete="current-password"><label for="pw-n">Nova senha (mínimo 8 caracteres)</label><input id="pw-n" type="password" autocomplete="new-password">`, 'Trocar senha', (l) => api('POST', 'me/password', { current: l.querySelector('#pw-c').value, password: l.querySelector('#pw-n').value }).then(() => toast('Senha trocada.')));
  else if (t.id === 'out') api('POST', 'auth/logout', {}).finally(() => (location.href = '/entrar/'));
});
document.addEventListener('change', (e) => { const d = e.target.dataset; if (d.roleOf) act(() => api('PUT', 'users/' + d.roleOf, { role: e.target.value }), 'Papel atualizado.'); });
document.addEventListener('focusout', (e) => { const d = e.target.dataset; if (d.reply) { const f = S.feedback.find((x) => x.id === d.reply); if (f && f.reply !== e.target.value) api('PUT', 'feedback/' + d.reply, { reply: e.target.value }).then(() => { f.reply = e.target.value; toast('Resposta salva.'); }, (er) => toast(er.message)); } });
document.addEventListener('submit', (e) => {
  if (e.target.id === 'fq') { e.preventDefault(); const v = document.getElementById('q-t').value.trim(); if (v.length < 5) { document.getElementById('q-e').textContent = 'Escreva sua dúvida.'; return; } act(() => api('POST', 'questions', { lessonId, text: v }), 'Dúvida enviada ao professor.'); }
  if (e.target.id === 'ffb') { e.preventDefault(); const st = UI.stars || S.myFeedback?.stars || 0, tx = document.getElementById('fb-t').value.trim(); if (!st || tx.length < 5) { document.getElementById('fb-e').textContent = !st ? 'Escolha de 1 a 5 estrelas.' : 'Escreva o seu relato.'; return; } act(() => api('POST', 'feedback', { stars: st, text: tx, city: document.getElementById('fb-c').value }), 'Obrigado! Seu relato foi enviado.'); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') document.getElementById('layer').innerHTML = ''; });
addEventListener('hashchange', route);

/* ---------- início: confere a conta e o papel ---------- */
(async () => {
  try {
    await load();
    const r = S.me.role;
    if (r !== ROLE && r !== 'admin') { location.replace('/' + r + '/'); return; }
    route();
  } catch (e) {
    document.getElementById('main').innerHTML = `<p class="loading">${esc(e.message)}</p>`;
  }
})();
})();
