'use strict';
const express = require('express');
const { formatarBrasilia } = require('../util/tempo');

const UID_OK = /^[0-9A-F]{4,20}$/;

function limpar(v, max) {
  const t = String(v ?? '').trim().replace(/\s+/g, ' ');
  return t ? t.slice(0, max) : null;
}

module.exports = function rfidRoutes(db, auth, servico) {
  const r = express.Router();
  r.use(auth.verificarAdmin);

  // Modo cadastro: o próximo cartão passado no leitor aparece no painel (e não abre a porta).
  r.get('/modo-cadastro', (req, res) => res.json(servico.statusCadastro()));
  r.post('/modo-cadastro', (req, res) => res.json(servico.definirCadastro(!!req.body?.ativo)));
  r.get('/modo-cadastro/ultima-leitura', (req, res) => res.json(servico.ultimaLeituraCadastro()));

  r.get('/', (req, res) => {
    res.json(db.prepare(`
      SELECT r.id, r.uid_rfid, r.nome_professor, r.ra, r.ativo, r.criado_em,
             (SELECT MAX(timestamp) FROM acessos_rfid a WHERE a.rfid_id = r.id AND a.autorizado = 1) AS ultimo_acesso
      FROM rfid_ids r ORDER BY COALESCE(r.nome_professor, 'zzz'), r.id`).all());
  });

  r.post('/', (req, res) => {
    const uid = String(req.body?.uid || '').trim().toUpperCase();
    if (!UID_OK.test(uid)) return res.status(400).json({ erro: 'UID inválido (use só 0-9 e A-F, de 4 a 20 caracteres).' });
    if (db.prepare('SELECT 1 FROM rfid_ids WHERE uid_rfid=?').get(uid)) return res.status(409).json({ erro: 'Esse cartão já está cadastrado.' });
    const info = db.prepare('INSERT INTO rfid_ids (uid_rfid, nome_professor, ra, ativo, criado_em) VALUES (?,?,?,1,?)')
      .run(uid, limpar(req.body?.nome, 80), limpar(req.body?.ra, 30), formatarBrasilia());
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  });

  r.put('/:id', (req, res) => {
    const id = Number(req.params.id);
    const atual = db.prepare('SELECT * FROM rfid_ids WHERE id=?').get(id);
    if (!atual) return res.status(404).json({ erro: 'Cartão não encontrado.' });
    const b = req.body || {};
    db.prepare('UPDATE rfid_ids SET nome_professor=?, ra=?, ativo=? WHERE id=?').run(
      'nome' in b ? limpar(b.nome, 80) : atual.nome_professor,
      'ra' in b ? limpar(b.ra, 30) : atual.ra,
      'ativo' in b ? (b.ativo ? 1 : 0) : atual.ativo,
      id
    );
    res.json({ ok: true });
  });

  // Cartão com histórico não é apagado (o log continua apontando para ele): só é desativado.
  r.delete('/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!db.prepare('SELECT 1 FROM rfid_ids WHERE id=?').get(id)) return res.status(404).json({ erro: 'Cartão não encontrado.' });
    const usado = db.prepare(`SELECT
        (SELECT COUNT(*) FROM eventos WHERE rfid_id=@id) + (SELECT COUNT(*) FROM acessos_rfid WHERE rfid_id=@id) +
        (SELECT COUNT(*) FROM sessoes_porta WHERE rfid_id=@id) + (SELECT COUNT(*) FROM chaves WHERE retirada_por=@id) AS n`).get({ id }).n;
    if (usado > 0) {
      db.prepare('UPDATE rfid_ids SET ativo=0 WHERE id=?').run(id);
      return res.json({ ok: true, desativado: true });
    }
    db.prepare('DELETE FROM rfid_ids WHERE id=?').run(id);
    res.json({ ok: true, desativado: false });
  });

  return r;
};
