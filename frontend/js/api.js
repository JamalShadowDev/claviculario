'use strict';
// Utilidades compartilhadas por todas as páginas.

const Sessao = {
  ler() { try { return JSON.parse(localStorage.getItem('sessao') || 'null'); } catch { return null; } },
  gravar(s) { try { localStorage.setItem('sessao', JSON.stringify(s)); } catch { /* modo privado */ } },
  limpar() { try { localStorage.removeItem('sessao'); } catch { /* ignora */ } },
  get token() { const s = this.ler(); return s ? s.token : null; },
  get admin() { const s = this.ler(); return !!s && s.role === 'admin'; },
};

async function api(rota, { metodo = 'GET', corpo, bruto = false } = {}) {
  const cab = {};
  if (corpo !== undefined) cab['Content-Type'] = 'application/json';
  if (Sessao.token) cab.Authorization = 'Bearer ' + Sessao.token;
  let r;
  try {
    r = await fetch('/api' + rota, { method: metodo, headers: cab, body: corpo !== undefined ? JSON.stringify(corpo) : undefined });
  } catch {
    const e = new Error('Sem conexão com o servidor.'); e.rede = true; throw e;
  }
  if (r.status === 401 && Sessao.token && rota !== '/auth/login') {
    Sessao.limpar();
    if (document.body.dataset.exige) location.href = '/login.html?volta=' + encodeURIComponent(location.pathname);
  }
  if (bruto) return r;
  let dados = null;
  try { dados = await r.json(); } catch { /* sem corpo */ }
  if (!r.ok) { const e = new Error((dados && dados.erro) || 'Erro ' + r.status); e.status = r.status; throw e; }
  return dados;
}

// Cria elementos sem innerHTML: nomes digitados pelo usuário nunca viram HTML.
function el(tag, attrs, ...filhos) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const f of filhos.flat()) if (f !== null && f !== undefined && f !== false) n.append(f.nodeType ? f : String(f));
  return n;
}

function toast(msg, erro = false) {
  document.querySelectorAll('.toast').forEach((t) => t.remove());
  const t = el('div', { class: 'toast' + (erro ? ' erro' : ''), role: 'status' }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), erro ? 6000 : 3000);
}

// "2026-11-13 12:00:08" -> "13/11 12:00:08"
function dataCurta(ts) {
  const m = /^\d{4}-(\d{2})-(\d{2}) (\d{2}:\d{2}(?::\d{2})?)/.exec(ts || '');
  return m ? `${m[2]}/${m[1]} ${m[3]}` : (ts || '');
}
function horaCurta(ts) { const m = /(\d{2}:\d{2})/.exec((ts || '').split(' ')[1] || ''); return m ? m[1] : ''; }
function duracao(seg) {
  if (seg === null || seg === undefined) return '';
  const s = Math.max(0, Math.round(seg));
  if (s < 60) return s + ' s';
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} min ${s % 60 ? (s % 60) + ' s' : ''}`.trim() : `${Math.floor(m / 60)} h ${m % 60} min`;
}
function rotuloChave(nome, numero) { return [nome, el('small', {}, ` (${numero})`)]; }

const ICONE_CHAVE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="M10.8 12.2 20 3m-4 4 3 3m-6-1 2 2"/></svg>';

// Monta o cabeçalho com o menu certo para o perfil de quem está logado.
function montarTopo(paginaAtual) {
  const s = Sessao.ler();
  const links = [['/', 'Painel']];
  if (s && s.role === 'admin') links.push(['/rfid.html', 'Cartões'], ['/logs.html', 'Logs'], ['/usuarios.html', 'Usuários']);

  const nav = el('nav', { class: 'nav', 'aria-label': 'Principal' },
    links.map(([href, txt]) => el('a', { href, 'aria-current': href === paginaAtual ? 'page' : false }, txt)));

  const quem = el('div', { class: 'usuario' });
  if (s) {
    quem.append(el('span', {}, `${s.login} · ${s.role === 'admin' ? 'administrador' : 'visualização'}`),
      el('button', { type: 'button', onclick: abrirTrocaSenha }, 'Trocar senha'),
      el('button', { type: 'button', onclick: sair }, 'Sair'));
  } else {
    quem.append(el('a', { href: '/login.html' }, 'Entrar'));
  }

  const marca = el('a', { class: 'marca', href: '/' });
  marca.innerHTML = ICONE_CHAVE;
  marca.append('Claviculário');
  const topo = el('header', { class: 'topo' }, el('div', { class: 'topo-in' }, marca, nav, quem));
  document.body.prepend(topo);
}

function sair() { Sessao.limpar(); location.href = '/login.html'; }

function abrirTrocaSenha() {
  const atual = el('input', { type: 'password', id: 'sn-atual', autocomplete: 'current-password' });
  const nova = el('input', { type: 'password', id: 'sn-nova', autocomplete: 'new-password' });
  const erro = el('p', { class: 'erro', role: 'alert' });
  const dlg = el('dialog', {},
    el('h2', {}, 'Trocar minha senha'),
    el('form', {
      method: 'dialog',
      onsubmit: async (e) => {
        e.preventDefault();
        try {
          await api('/auth/senha', { metodo: 'POST', corpo: { atual: atual.value, nova: nova.value } });
          dlg.close(); toast('Senha alterada.');
        } catch (x) { erro.textContent = x.message; }
      },
    },
      el('div', { class: 'campo' }, el('label', { for: 'sn-atual' }, 'Senha atual'), atual),
      el('div', { class: 'campo' }, el('label', { for: 'sn-nova' }, 'Nova senha'), nova, el('p', { class: 'dica' }, 'Mínimo de 4 caracteres.')),
      erro,
      el('div', { class: 'dialogo-acoes' },
        el('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancelar'),
        el('button', { type: 'submit', class: 'btn principal' }, 'Salvar senha'))));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}

// Páginas que exigem login (data-exige="admin" ou "login").
async function guardar() {
  const exige = document.body.dataset.exige;
  if (!exige) return true;
  const s = Sessao.ler();
  if (!s || (exige === 'admin' && s.role !== 'admin')) {
    location.href = '/login.html?volta=' + encodeURIComponent(location.pathname);
    return false;
  }
  return true;
}

// Baixa um CSV protegido por login.
async function baixar(rota, nome) {
  const r = await api(rota, { bruto: true });
  if (!r.ok) { toast('Não foi possível exportar.', true); return; }
  const url = URL.createObjectURL(await r.blob());
  const a = el('a', { href: url, download: nome });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
