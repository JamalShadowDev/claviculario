'use strict';
const express = require('express');

module.exports = function eventosRoutes(db, auth) {
  const r = express.Router();

  // Histórico recente. Visualizador: até 30 linhas e sem RA. Admin: até 200 (?limite=) com RA.
  // O histórico completo, filtrável e exportável fica em /api/logs (só admin).
  r.get('/', auth.verificarToken, (req, res) => {
    const admin = req.usuario.role === 'admin';
    const teto = admin ? 200 : 30;
    const pedido = parseInt(req.query.limite, 10);
    const limite = Math.min(Number.isFinite(pedido) && pedido > 0 ? pedido : 30, teto);
    const linhas = db.prepare(`
      SELECT e.id, e.tipo, e.timestamp, e.origem, c.uid_fisico + 1 AS numero, c.nome AS chave_nome,
             r.nome_professor AS professor, r.ra AS ra
      FROM eventos e
      JOIN chaves c ON c.id = e.chave_id
      LEFT JOIN rfid_ids r ON r.id = e.rfid_id
      ORDER BY e.id DESC LIMIT ?`).all(limite);
    res.json(admin ? linhas : linhas.map(({ ra, origem, ...resto }) => resto));
  });

  return r;
};
