'use strict';
const express = require('express');
const { gerarCsv } = require('../util/csv');

// Logs completos (só admin): paginados, filtráveis e exportáveis em CSV.
// Cada tipo declara: SQL base, colunas filtráveis por texto, coluna de data e colunas do CSV.
const TIPOS = {
  eventos: {
    from: `FROM eventos e JOIN chaves c ON c.id = e.chave_id LEFT JOIN rfid_ids r ON r.id = e.rfid_id`,
    select: `e.id, e.timestamp, e.tipo, e.origem, c.uid_fisico + 1 AS numero, c.nome AS chave_nome,
             r.nome_professor AS professor, r.ra AS ra`,
    busca: ['c.nome', 'r.nome_professor', 'r.ra'],
    data: 'e.timestamp',
    filtros: { tipo: 'e.tipo', chave: 'c.id', cartao: 'e.rfid_id' },
    ordem: 'e.id DESC',
    csv: [
      { titulo: 'Data/hora', campo: 'timestamp' }, { titulo: 'Tipo', campo: 'tipo' },
      { titulo: 'Nº da chave', campo: 'numero' }, { titulo: 'Laboratório', campo: 'chave_nome' },
      { titulo: 'Professor', campo: 'professor' }, { titulo: 'RA', campo: 'ra' }, { titulo: 'Origem', campo: 'origem' },
    ],
  },
  sessoes: {
    from: `FROM sessoes_porta s LEFT JOIN rfid_ids r ON r.id = s.rfid_id`,
    select: `s.id, s.abertura_ts, s.fechamento_ts, s.duracao_segundos, s.fechada_automaticamente, s.encerramento,
             r.nome_professor AS professor, r.ra AS ra`,
    busca: ['r.nome_professor', 'r.ra'],
    data: 's.abertura_ts',
    filtros: { cartao: 's.rfid_id' },
    ordem: 's.id DESC',
    csv: [
      { titulo: 'Abertura', campo: 'abertura_ts' }, { titulo: 'Fechamento', campo: 'fechamento_ts' },
      { titulo: 'Duração (s)', campo: 'duracao_segundos' }, { titulo: 'Professor', campo: 'professor' },
      { titulo: 'RA', campo: 'ra' }, { titulo: 'Encerramento', campo: 'encerramento' },
      { titulo: 'Fechada automaticamente', valor: (l) => (l.fechada_automaticamente ? 'sim' : 'não') },
    ],
  },
  acessos: {
    from: `FROM acessos_rfid a LEFT JOIN rfid_ids r ON r.id = a.rfid_id`,
    select: `a.id, a.timestamp, a.uid_lido, a.autorizado, r.nome_professor AS professor, r.ra AS ra`,
    busca: ['a.uid_lido', 'r.nome_professor', 'r.ra'],
    data: 'a.timestamp',
    filtros: { autorizado: 'a.autorizado', cartao: 'a.rfid_id' },
    ordem: 'a.id DESC',
    csv: [
      { titulo: 'Data/hora', campo: 'timestamp' }, { titulo: 'UID lido', campo: 'uid_lido' },
      { titulo: 'Professor', campo: 'professor' }, { titulo: 'RA', campo: 'ra' },
      { titulo: 'Resultado', valor: (l) => (l.autorizado ? 'autorizado' : 'negado') },
    ],
  },
};

const DATA_OK = /^\d{4}-\d{2}-\d{2}$/;
const MAX_CSV = 50000;

module.exports = function logsRoutes(db, auth) {
  const r = express.Router();
  r.use(auth.verificarAdmin);

  r.get('/:tipo', (req, res) => {
    const def = TIPOS[req.params.tipo];
    if (!def) return res.status(404).json({ erro: 'Tipo de log desconhecido.' });

    const onde = [];
    const args = [];
    const { de, ate, q } = req.query;
    if (de) { if (!DATA_OK.test(de)) return res.status(400).json({ erro: 'Data inicial inválida.' }); onde.push(`${def.data} >= ?`); args.push(`${de} 00:00:00`); }
    if (ate) { if (!DATA_OK.test(ate)) return res.status(400).json({ erro: 'Data final inválida.' }); onde.push(`${def.data} <= ?`); args.push(`${ate} 23:59:59`); }
    if (q) {
      const termo = `%${String(q).replace(/[\\%_]/g, '\\$&')}%`;
      onde.push('(' + def.busca.map((c) => `${c} LIKE ? ESCAPE '\\'`).join(' OR ') + ')');
      def.busca.forEach(() => args.push(termo));
    }
    for (const [param, coluna] of Object.entries(def.filtros)) {
      const v = req.query[param];
      if (v === undefined || v === '') continue;
      if (param === 'tipo') {
        if (!['retirada', 'devolucao'].includes(v)) return res.status(400).json({ erro: 'Tipo inválido.' });
        onde.push(`${coluna} = ?`); args.push(v);
      } else {
        const n = Number(v);
        if (!Number.isFinite(n)) return res.status(400).json({ erro: `Filtro "${param}" inválido.` });
        onde.push(`${coluna} = ?`); args.push(n);
      }
    }
    const filtroSql = onde.length ? 'WHERE ' + onde.join(' AND ') : '';

    if (req.query.formato === 'csv') {
      const linhas = db.prepare(`SELECT ${def.select} ${def.from} ${filtroSql} ORDER BY ${def.ordem} LIMIT ${MAX_CSV}`).all(...args);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${req.params.tipo}.csv"`);
      return res.send(gerarCsv(def.csv, linhas));
    }

    const limite = Math.min(Math.max(parseInt(req.query.limite, 10) || 50, 1), 200);
    const pagina = Math.max(parseInt(req.query.pagina, 10) || 1, 1);
    const total = db.prepare(`SELECT COUNT(*) n ${def.from} ${filtroSql}`).get(...args).n;
    const linhas = db.prepare(`SELECT ${def.select} ${def.from} ${filtroSql} ORDER BY ${def.ordem} LIMIT ? OFFSET ?`)
      .all(...args, limite, (pagina - 1) * limite);
    res.json({ total, pagina, limite, paginas: Math.max(1, Math.ceil(total / limite)), linhas });
  });

  return r;
};
