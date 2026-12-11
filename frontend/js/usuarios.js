'use strict';
(async () => {
  if (!(await guardar())) return;
  montarTopo('/usuarios.html');
  const main = document.getElementById('conteudo');
  const corpo = el('tbody');
  const login = el('input', { type: 'text', id: 'u-login', autocapitalize: 'none', required: true, maxlength: 30 });
  const senha = el('input', { type: 'text', id: 'u-senha', required: true, autocomplete: 'off' });
  const papel = el('select', { id: 'u-papel' }, el('option', { value: 'visualizador' }, 'Visualização'), el('option', { value: 'admin' }, 'Administrador'));
  const erro = el('p', { class: 'erro', role: 'alert' });

  main.append(
    el('div', { class: 'cabeca' }, el('div', {}, el('h1', {}, 'Usuários do painel'),
      el('p', {}, 'Visualização vê o painel e as últimas 30 movimentações. Administrador gerencia tudo.'))),
    el('div', { class: 'cartao' },
      el('h2', { style: 'margin-bottom:12px' }, 'Novo usuário'),
      el('form', { onsubmit: async (e) => {
        e.preventDefault(); erro.textContent = '';
        try {
          await api('/auth/usuarios', { metodo: 'POST', corpo: { login: login.value, senha: senha.value, role: papel.value } });
          toast('Usuário criado.'); login.value = ''; senha.value = ''; carregar();
        } catch (x) { erro.textContent = x.message; }
      } },
        el('div', { class: 'linha-form' },
          el('div', { class: 'campo' }, el('label', { for: 'u-login' }, 'Usuário'), login),
          el('div', { class: 'campo' }, el('label', { for: 'u-senha' }, 'Senha inicial'), senha),
          el('div', { class: 'campo' }, el('label', { for: 'u-papel' }, 'Perfil'), papel),
          el('button', { type: 'submit', class: 'btn principal' }, 'Criar usuário')), erro)),
    el('div', { class: 'rolagem', style: 'margin-top:16px' }, el('table', {},
      el('thead', {}, el('tr', {}, ['Usuário', 'Perfil', 'Senha', ''].map((t) => el('th', {}, t)))), corpo)));

  async function carregar() {
    const eu = Sessao.ler().login.toLowerCase();
    const lista = await api('/auth/usuarios');
    corpo.replaceChildren(...lista.map((u) => el('tr', {},
      el('td', {}, u.login, u.login.toLowerCase() === eu ? el('span', { class: 'selo neutro', style: 'margin-left:8px' }, 'você') : null),
      el('td', {}, u.role === 'admin' ? 'Administrador' : 'Visualização'),
      el('td', {}, u.senha_padrao ? el('span', { class: 'selo ruim' }, 'Temporária — trocar') : el('span', { class: 'selo ok' }, 'Definida pelo usuário')),
      el('td', { class: 'acoes' },
        el('button', { class: 'btn pequeno', type: 'button', onclick: () => redefinir(u) }, 'Redefinir senha'),
        u.login.toLowerCase() === eu ? null : el('button', { class: 'btn pequeno perigo', type: 'button', onclick: () => apagar(u) }, 'Apagar')))));
  }
  async function redefinir(u) {
    const nova = prompt(`Nova senha temporária para ${u.login} (mínimo 4 caracteres):`);
    if (!nova) return;
    try { await api(`/auth/usuarios/${u.id}/senha`, { metodo: 'PUT', corpo: { senha: nova } }); toast('Senha redefinida.'); carregar(); }
    catch (x) { toast(x.message, true); }
  }
  async function apagar(u) {
    if (!confirm(`Apagar o usuário ${u.login}?`)) return;
    try { await api('/auth/usuarios/' + u.id, { metodo: 'DELETE' }); toast('Usuário apagado.'); carregar(); }
    catch (x) { toast(x.message, true); }
  }
  carregar().catch((x) => toast(x.message, true));
})();
