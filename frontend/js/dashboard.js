'use strict';
montarTopo('/');

const ICONE_LAPIS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const ehAdmin = Sessao.admin;
let ultimaChaves = '', ultimoHist = '';

function cartaoChave(c) {
  const fora = c.status_atual === 'retirada';
  let detalhe;
  if (!fora) detalhe = 'No lugar';
  else {
    const desde = c.retirada_em ? ' desde ' + horaCurta(c.retirada_em) : '';
    detalhe = c.retirada_por_nome ? `Com ${c.retirada_por_nome}${desde}` : `Retirada sem identificação${desde}`;
  }
  const li = el('li', { class: 'gancho ' + (fora ? 'fora' : 'no-lugar') },
    el('div', { class: 'nome' }, rotuloChave(c.nome, c.numero)),
    el('div', { class: 'detalhe' }, detalhe));
  if (ehAdmin) {
    const b = el('button', { type: 'button', class: 'editar', 'aria-label': `Renomear ${c.nome}`, title: 'Renomear', onclick: () => renomear(c) });
    b.innerHTML = ICONE_LAPIS;
    li.append(b);
  }
  return li;
}

function renomear(c) {
  const campo = el('input', { type: 'text', id: 'rn-nome', maxlength: 40, value: c.nome, required: true });
  const erro = el('p', { class: 'erro', role: 'alert' });
  const dlg = el('dialog', {},
    el('h2', {}, `Renomear a chave ${c.numero}`),
    el('form', {
      method: 'dialog',
      onsubmit: async (e) => {
        e.preventDefault();
        try {
          await api('/chaves/' + c.id, { metodo: 'PUT', corpo: { nome: campo.value } });
          dlg.close(); toast('Nome atualizado.'); ultimaChaves = ''; atualizar();
        } catch (x) { erro.textContent = x.message; }
      },
    },
      el('div', { class: 'campo' },
        el('label', { for: 'rn-nome' }, 'Nome do laboratório'), campo,
        el('p', { class: 'dica' }, `O número ${c.numero} é fixo (posição física) e aparece sempre ao lado do nome.`)),
      erro,
      el('div', { class: 'dialogo-acoes' },
        el('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancelar'),
        el('button', { type: 'submit', class: 'btn principal' }, 'Salvar nome'))));
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  campo.select();
}

function desenharChaves(chaves) {
  const chave = JSON.stringify(chaves);
  if (chave !== ultimaChaves) {
    ultimaChaves = chave;
    document.getElementById('chaves').replaceChildren(...chaves.map(cartaoChave));
  }
  const fora = chaves.filter((c) => c.status_atual === 'retirada').length;
  document.getElementById('resumo').textContent =
    fora === 0 ? `Todas as ${chaves.length} chaves estão no lugar.` : `${chaves.length - fora} no lugar · ${fora} fora`;
}

function desenharHistorico(linhas) {
  const chave = JSON.stringify(linhas);
  if (chave === ultimoHist) return;
  ultimoHist = chave;
  const ul = document.getElementById('historico');
  if (!linhas.length) { ul.replaceChildren(el('li', { class: 'vazio' }, 'Nenhuma movimentação registrada ainda.')); return; }
  ul.replaceChildren(...linhas.map((e) => el('li', { class: e.tipo },
    el('strong', {}, e.tipo === 'retirada' ? 'Retirada' : 'Devolução'), ' · ', rotuloChave(e.chave_nome, e.numero),
    el('div', {}, e.professor || 'Não identificado'),
    el('div', { class: 'quando' }, dataCurta(e.timestamp)))));
}

function desenharSituacao(s) {
  const bA = document.getElementById('b-arduino'), tA = document.getElementById('t-arduino');
  bA.className = 'bolinha ' + (s.arduinoOnline ? 'ok' : 'ruim');
  tA.textContent = s.arduinoOnline ? 'Claviculário conectado' : 'Claviculário sem comunicação — as informações podem estar desatualizadas';
  const bP = document.getElementById('b-porta'), tP = document.getElementById('t-porta');
  if (!s.arduinoOnline) { bP.className = 'bolinha'; tP.textContent = ''; return; }
  if (s.portaAberta) {
    bP.className = 'bolinha alerta';
    const quem = s.sessao && s.sessao.professor ? ` por ${s.sessao.professor}` : ' (sem identificação)';
    tP.textContent = `Porta aberta${quem}${s.sessao ? ' há ' + duracao(s.sessao.segundos) : ''}`;
  } else { bP.className = 'bolinha ok'; tP.textContent = 'Porta fechada'; }
}

async function atualizar() {
  const avisoRede = document.getElementById('aviso-rede');
  try {
    const [chaves, status] = await Promise.all([api('/chaves'), api('/status')]);
    desenharChaves(chaves); desenharSituacao(status);
    avisoRede.classList.add('oculto');
  } catch (e) {
    if (e.rede) avisoRede.classList.remove('oculto');
    return;
  }
  if (Sessao.token) {
    try { desenharHistorico(await api('/eventos?limite=30')); } catch { /* sessão expirada: api() já trata */ }
  } else {
    document.getElementById('hist-aviso').classList.remove('oculto');
  }
}

atualizar();
setInterval(() => { if (!document.hidden) atualizar(); }, 5000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) atualizar(); });
