'use strict';
const express = require('express');

const SQL = `
  SELECT c.id, c.uid_fisico + 1 AS numero, c.nome, c.status_atual, c.retirada_em,
         r.nome_professor AS retirada_por_nome,
         CASE WHEN c.retirada_por IS NULL THEN 0 ELSE 1 END AS identificado
  FROM chaves c LEFT JOIN rfid_ids r ON r.id = c.retirada_por
  ORDER BY c.uid_fisico`;

module.exports = function chavesRoutes(db, auth) {
  const r = express.Router();

  // Público: o painel de visualização mostra o estado das chaves sem precisar de login.
  r.get('/', (req, res) => {
    res.json(db.prepare(SQL).all().map((c) => ({
      ...c,
      // Retirada sem cartão (porta aberta sem identificação) aparece como "não identificado".
      retirada_por_nome: c.status_atual === 'retirada' ? c.retirada_por_nome || (c.identificado ? 'Cartão sem nome' : null) : null,
    })));
  });

  // Admin: renomear (nome do laboratório). O número físico (1-16) nunca muda.
  r.put('/:id', auth.verificarAdmin, (req, res) => {
    const nome = String(req.body?.nome ?? '').trim().replace(/\s+/g, ' ');
    if (nome.length < 1 || nome.length > 40) return res.status(400).json({ erro: 'O nome precisa ter de 1 a 40 caracteres.' });
    const id = Number(req.params.id);
    if (!db.prepare('SELECT 1 FROM chaves WHERE id=?').get(id)) return res.status(404).json({ erro: 'Chave não encontrada.' });
    const dup = db.prepare('SELECT 1 FROM chaves WHERE nome = ? COLLATE NOCASE AND id != ?').get(nome, id);
    if (dup) return res.status(409).json({ erro: 'Já existe outra chave com esse nome.' });
    db.prepare('UPDATE chaves SET nome=? WHERE id=?').run(nome, id);
    res.json({ ok: true, nome });
  });

  return r;
};
