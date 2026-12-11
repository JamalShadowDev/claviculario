'use strict';
(async () => {
  if (!(await guardar())) return;
  montarTopo('/logs.html');

  const ABAS = {
    eventos: { nome: 'Retiradas e devoluções', cols: ['Data/hora', 'Tipo', 'Chave', 'Professor', 'RA', 'Origem'],
      filtro: { nome: 'tipo', rotulo: 'Tipo', opcoes: [['', 'Todos'], ['retirada', 'Retirada'], ['devolucao', 'Devolução']] },
      linha: (l) => [dataCurta(l.timestamp),
        el('span', { class: 'selo ' + (l.tipo === 'retirada' ? 'ruim' : 'ok') }, l.tipo === 'retirada' ? 'Retirada' : 'Devolução'),
        rotuloChave(l.chave_nome, l.numero), l.professor || 'Não identificado', l.ra || '—',
        l.origem === 'sincronizacao' ? 'Correção automática' : 'Sensor'] },
    sessoes: { nome: 'Aberturas da porta', cols: ['Abertura', 'Fechamento', 'Duração', 'Professor', 'RA', 'Encerrada por'],
      linha: (l) => [dataCurta(l.abertura_ts), l.fechamento_ts ? dataCurta(l.fechamento_ts) : el('em', {}, 'aberta'),
        duracao(l.duracao_segundos) || '—', l.professor || 'Sem cartão', l.ra || '—',
        { sensor: 'Porta fechou', timeout: 'Tempo máximo', sincronizacao: 'Correção', reinicio: 'Reinício do servidor' }[l.encerramento] || '—'] },
    acessos: { nome: 'Leituras de cartão', cols: ['Data/hora', 'UID lido', 'Professor', 'RA', 'Resultado'],
      filtro: { nome: 'autorizado', rotulo: 'Resultado', opcoes: [['', 'Todos'], ['1', 'Autorizado'], ['0', 'Negado']] },
      linha: (l) => [dataCurta(l.timestamp), el('span', { class: 'uid', style: 'font-size:.9rem' }, l.uid_lido), l.professor || '—', l.ra || '—',
        el('span', { class: 'selo ' + (l.autorizado ? 'ok' : 'ruim') }, l.autorizado ? 'Autorizado' : 'Negado')] },
  };

  let aba = 'eventos', pagina = 1;
  const de = el('input', { type: 'date', id: 'l-de' });
  const ate = el('input', { type: 'date', id: 'l-ate' });
  const busca = el('input', { type: 'search', id: 'l-q', placeholder: 'Professor, RA, laboratório…' });
  const filtroSel = el('select', { id: 'l-f' });
  const filtroBox = el('div', { class: 'campo' }, el('label', { for: 'l-f', id: 'l-f-rotulo' }, 'Tipo'), filtroSel);
  const abasEl = el('div', { class: 'abas', role: 'tablist' });
  const cab = el('tr'); const corpo = el('tbody');
  const pagEl = el('div', { class: 'paginacao' });

  function consulta(extra = {}) {
    const p = new URLSearchParams();
    if (de.value) p.set('de', de.value);
    if (ate.value) p.set('ate', ate.value);
    if (busca.value.trim()) p.set('q', busca.value.trim());
    const f = ABAS[aba].filtro;
    if (f && filtroSel.value) p.set(f.nome, filtroSel.value);
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    return p.toString();
  }

  async function carregar() {
    const def = ABAS[aba];
    cab.replaceChildren(...def.cols.map((c) => el('th', {}, c)));
    try {
      const r = await api(`/logs/${aba}?${consulta({ pagina, limite: 50 })}`);
      corpo.replaceChildren(...(r.linhas.length
        ? r.linhas.map((l) => el('tr', {}, def.linha(l).map((c) => el('td', {}, c))))
        : [el('tr', {}, el('td', { colspan: def.cols.length, class: 'vazio' }, 'Nenhum registro com esses filtros.'))]));
      pagEl.replaceChildren(
        el('span', {}, `${r.total} registro${r.total === 1 ? '' : 's'} · página ${r.pagina} de ${r.paginas}`),
        el('button', { class: 'btn pequeno', type: 'button', disabled: r.pagina <= 1, onclick: () => { pagina--; carregar(); } }, 'Anterior'),
        el('button', { class: 'btn pequeno', type: 'button', disabled: r.pagina >= r.paginas, onclick: () => { pagina++; carregar(); } }, 'Próxima'));
    } catch (e) { toast(e.message, true); }
  }

  function escolherAba(nome) {
    aba = nome; pagina = 1;
    abasEl.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.aba === nome)));
    const f = ABAS[nome].filtro;
    filtroBox.classList.toggle('oculto', !f);
    if (f) {
      document.getElementById('l-f-rotulo').textContent = f.rotulo;
      filtroSel.replaceChildren(...f.opcoes.map(([v, t]) => el('option', { value: v }, t)));
    }
    carregar();
  }

  for (const [id, def] of Object.entries(ABAS)) {
    abasEl.append(el('button', { type: 'button', role: 'tab', 'data-aba': id, onclick: () => escolherAba(id) }, def.nome));
  }

  const form = el('form', { class: 'cartao', style: 'margin-bottom:14px', onsubmit: (e) => { e.preventDefault(); pagina = 1; carregar(); } },
    el('div', { class: 'linha-form' },
      el('div', { class: 'campo' }, el('label', { for: 'l-de' }, 'De'), de),
      el('div', { class: 'campo' }, el('label', { for: 'l-ate' }, 'Até'), ate),
      el('div', { class: 'campo', style: 'flex-basis:220px' }, el('label', { for: 'l-q' }, 'Buscar'), busca),
      filtroBox,
      el('button', { type: 'submit', class: 'btn principal' }, 'Filtrar'),
      el('button', { type: 'button', class: 'btn', onclick: () => baixar(`/logs/${aba}?${consulta({ formato: 'csv' })}`, `${aba}.csv`) }, 'Exportar CSV')));

  document.getElementById('conteudo').append(
    el('div', { class: 'cabeca' }, el('div', {}, el('h1', {}, 'Logs completos'),
      el('p', {}, 'Todo o histórico, com filtros. O CSV abre direto no Excel e respeita os filtros aplicados.'))),
    abasEl, form,
    el('div', { class: 'rolagem' }, el('table', {}, el('thead', {}, cab), corpo)), pagEl);

  escolherAba('eventos');
})();
