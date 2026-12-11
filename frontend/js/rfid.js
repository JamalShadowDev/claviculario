'use strict';
(async () => {
  if (!(await guardar())) return;
  montarTopo('/rfid.html');

  const main = document.getElementById('conteudo');
  const btnModo = el('button', { type: 'button', class: 'btn principal' }, 'Cadastrar novo cartão');
  const leitura = el('div', { class: 'leitura oculto', 'aria-live': 'polite' });
  const corpo = el('tbody');
  main.append(
    el('div', { class: 'cabeca' }, el('div', {}, el('h1', {}, 'Cartões de acesso'),
      el('p', {}, 'Quem pode abrir a porta. Nome e RA são opcionais (útil para o cartão mestre).')), btnModo),
    leitura,
    el('div', { class: 'rolagem' }, el('table', {},
      el('thead', {}, el('tr', {}, ['Nome', 'RA', 'UID', 'Situação', 'Último acesso', ''].map((t) => el('th', {}, t)))), corpo)));

  let cadastroAtivo = false, timer = null, cartoes = [];

  async function carregar() {
    cartoes = await api('/rfid');
    corpo.replaceChildren(...(cartoes.length ? cartoes.map(linha)
      : [el('tr', {}, el('td', { colspan: 6, class: 'vazio' }, 'Nenhum cartão cadastrado. Use "Cadastrar novo cartão" e aproxime o cartão do leitor.'))]));
  }

  function linha(c) {
    return el('tr', {},
      el('td', {}, c.nome_professor || el('em', {}, 'Sem nome')),
      el('td', {}, c.ra || '—'),
      el('td', { class: 'uid', style: 'font-size:.95rem' }, c.uid_rfid),
      el('td', {}, el('span', { class: 'selo ' + (c.ativo ? 'ok' : 'neutro') }, c.ativo ? 'Ativo' : 'Desativado')),
      el('td', {}, c.ultimo_acesso ? dataCurta(c.ultimo_acesso) : '—'),
      el('td', { class: 'acoes' },
        el('button', { class: 'btn pequeno', type: 'button', onclick: () => editar(c) }, 'Editar'),
        el('button', { class: 'btn pequeno', type: 'button', onclick: () => alternar(c) }, c.ativo ? 'Desativar' : 'Ativar'),
        el('button', { class: 'btn pequeno perigo', type: 'button', onclick: () => remover(c) }, 'Remover')));
  }

  async function alternar(c) {
    try { await api('/rfid/' + c.id, { metodo: 'PUT', corpo: { ativo: !c.ativo } }); toast(c.ativo ? 'Cartão desativado.' : 'Cartão ativado.'); carregar(); }
    catch (e) { toast(e.message, true); }
  }
  async function remover(c) {
    if (!confirm(`Remover o cartão de ${c.nome_professor || c.uid_rfid}?\nSe ele já tem histórico, será só desativado.`)) return;
    try {
      const r = await api('/rfid/' + c.id, { metodo: 'DELETE' });
      toast(r.desativado ? 'Cartão tem histórico: foi desativado.' : 'Cartão removido.'); carregar();
    } catch (e) { toast(e.message, true); }
  }

  function formulario({ titulo, cartao, uid, aoSalvar }) {
    const nome = el('input', { type: 'text', id: 'f-nome', maxlength: 80, value: cartao ? cartao.nome_professor || '' : '' });
    const ra = el('input', { type: 'text', id: 'f-ra', maxlength: 30, value: cartao ? cartao.ra || '' : '' });
    const erro = el('p', { class: 'erro', role: 'alert' });
    const dlg = el('dialog', {}, el('h2', {}, titulo),
      el('form', { method: 'dialog', onsubmit: async (e) => {
        e.preventDefault();
        try { await aoSalvar({ nome: nome.value, ra: ra.value }); dlg.close(); } catch (x) { erro.textContent = x.message; }
      } },
        uid ? el('p', {}, 'Cartão: ', el('span', { class: 'uid', style: 'font-size:1rem' }, uid)) : null,
        el('div', { class: 'campo' }, el('label', { for: 'f-nome' }, 'Nome do professor'), nome, el('p', { class: 'dica' }, 'Opcional.')),
        el('div', { class: 'campo' }, el('label', { for: 'f-ra' }, 'RA'), ra, el('p', { class: 'dica' }, 'Opcional.')),
        erro,
        el('div', { class: 'dialogo-acoes' },
          el('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancelar'),
          el('button', { type: 'submit', class: 'btn principal' }, 'Salvar'))));
    dlg.addEventListener('close', () => dlg.remove());
    document.body.append(dlg); dlg.showModal(); nome.focus();
  }

  function editar(c) {
    formulario({ titulo: 'Editar cartão', cartao: c, uid: c.uid_rfid,
      aoSalvar: async (d) => { await api('/rfid/' + c.id, { metodo: 'PUT', corpo: d }); toast('Cartão atualizado.'); carregar(); } });
  }

  // ---- modo cadastro ----
  function desenharLeitura(l) {
    if (!cadastroAtivo) { leitura.classList.add('oculto'); return; }
    leitura.classList.remove('oculto');
    if (!l) {
      leitura.replaceChildren(el('strong', { class: 'pulsa' }, 'Aproxime o cartão do leitor…'),
        el('p', { class: 'dica' }, 'Neste modo a porta não abre. O modo termina sozinho depois de alguns minutos.'),
        el('button', { class: 'btn', type: 'button', onclick: () => definirModo(false) }, 'Cancelar'));
    } else if (l.existe) {
      leitura.replaceChildren(el('div', { class: 'uid' }, l.uid),
        el('p', {}, `Esse cartão já está cadastrado${l.nome ? ' (' + l.nome + ')' : ''}.`),
        el('button', { class: 'btn', type: 'button', onclick: () => definirModo(false) }, 'Fechar'));
    } else {
      leitura.replaceChildren(el('div', { class: 'uid' }, l.uid), el('p', {}, 'Cartão novo lido.'),
        el('button', { class: 'btn principal', type: 'button', onclick: () => cadastrar(l.uid) }, 'Cadastrar este cartão'), ' ',
        el('button', { class: 'btn', type: 'button', onclick: () => definirModo(false) }, 'Cancelar'));
    }
  }

  async function cadastrar(uid) {
    formulario({ titulo: 'Cadastrar cartão', uid,
      aoSalvar: async (d) => {
        await api('/rfid', { metodo: 'POST', corpo: { uid, ...d } });
        toast('Cartão cadastrado.'); await definirModo(false); carregar();
      } });
  }

  async function sondar() {
    try {
      const r = await api('/rfid/modo-cadastro/ultima-leitura');
      if (!r.ativo && cadastroAtivo) { cadastroAtivo = false; btnModo.textContent = 'Cadastrar novo cartão'; pararSonda(); }
      if (r.leitura) { pararSonda(); desenharLeitura(r.leitura); } else desenharLeitura(null);
    } catch { /* tenta de novo no próximo ciclo */ }
  }
  function pararSonda() { clearInterval(timer); timer = null; }

  async function definirModo(ativo) {
    try {
      await api('/rfid/modo-cadastro', { metodo: 'POST', corpo: { ativo } });
      cadastroAtivo = ativo;
      btnModo.textContent = ativo ? 'Cancelar cadastro' : 'Cadastrar novo cartão';
      pararSonda();
      if (ativo) { desenharLeitura(null); timer = setInterval(sondar, 1200); } else desenharLeitura(null);
    } catch (e) { toast(e.message, true); }
  }
  btnModo.addEventListener('click', () => definirModo(!cadastroAtivo));
  // Se o usuário sair da página com o modo ligado, desliga (não deixa o leitor "preso" sem abrir a porta).
  window.addEventListener('pagehide', () => {
    if (cadastroAtivo) fetch('/api/rfid/modo-cadastro', { method: 'POST', keepalive: true,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + Sessao.token }, body: '{"ativo":false}' });
  });

  // Estado inicial: se o servidor ficou com o modo ligado (página recarregada), desliga.
  try { const m = await api('/rfid/modo-cadastro'); if (m.ativo) await api('/rfid/modo-cadastro', { metodo: 'POST', corpo: { ativo: false } }); } catch { /* ignora */ }
  carregar().catch((e) => toast(e.message, true));
})();
