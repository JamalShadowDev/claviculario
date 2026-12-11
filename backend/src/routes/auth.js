'use strict';
const express = require('express');
const bcrypt = require('bcryptjs');

module.exports = function authRoutes(db, auth) {
  const r = express.Router();
  const { verificarToken, verificarAdmin, assinar } = auth;

  // Freio simples contra tentativa e erro: 8 falhas por minuto por IP+login.
  const falhas = new Map();
  function bloqueado(chave) {
    const agora = Date.now();
    const lista = (falhas.get(chave) || []).filter((t) => agora - t < 60_000);
    falhas.set(chave, lista);
    return lista.length >= 8;
  }

  r.post('/login', (req, res) => {
    const login = String(req.body?.login || '').trim();
    const senha = String(req.body?.senha || '');
    if (!login || !senha) return res.status(400).json({ erro: 'Informe usuário e senha.' });

    const chave = `${req.ip}|${login.toLowerCase()}`;
    if (bloqueado(chave)) return res.status(429).json({ erro: 'Muitas tentativas. Aguarde um minuto.' });

    const u = db.prepare('SELECT * FROM usuarios WHERE login = ? COLLATE NOCASE').get(login);
    if (!u || !bcrypt.compareSync(senha, u.senha_hash)) {
      falhas.get(chave).push(Date.now());
      return res.status(401).json({ erro: 'Usuário ou senha incorretos.' });
    }
    res.json({ token: assinar(u), login: u.login, role: u.role, senhaPadrao: !!u.senha_padrao });
  });

  r.get('/me', verificarToken, (req, res) => {
    const u = db.prepare('SELECT login, role, senha_padrao FROM usuarios WHERE id = ?').get(req.usuario.id);
    res.json({ login: u.login, role: u.role, senhaPadrao: !!u.senha_padrao });
  });

  // Trocar a própria senha.
  r.post('/senha', verificarToken, (req, res) => {
    const atual = String(req.body?.atual || '');
    const nova = String(req.body?.nova || '');
    if (nova.length < 4) return res.status(400).json({ erro: 'A nova senha precisa ter ao menos 4 caracteres.' });
    const u = db.prepare('SELECT * FROM usuarios WHERE id = ?').get(req.usuario.id);
    if (!bcrypt.compareSync(atual, u.senha_hash)) return res.status(400).json({ erro: 'Senha atual incorreta.' });
    db.prepare('UPDATE usuarios SET senha_hash=?, senha_padrao=0 WHERE id=?').run(bcrypt.hashSync(nova, 10), u.id);
    res.json({ ok: true });
  });

  // ---- gerenciamento de usuários (admin) ----
  r.get('/usuarios', verificarAdmin, (req, res) => {
    res.json(db.prepare('SELECT id, login, role, senha_padrao, criado_em FROM usuarios ORDER BY login').all());
  });

  r.post('/usuarios', verificarAdmin, (req, res) => {
    const login = String(req.body?.login || '').trim();
    const senha = String(req.body?.senha || '');
    const role = req.body?.role === 'admin' ? 'admin' : 'visualizador';
    if (!/^[\w.-]{3,30}$/.test(login)) return res.status(400).json({ erro: 'Usuário: 3 a 30 letras, números, ponto, hífen ou _.' });
    if (senha.length < 4) return res.status(400).json({ erro: 'A senha precisa ter ao menos 4 caracteres.' });
    if (db.prepare('SELECT 1 FROM usuarios WHERE login = ? COLLATE NOCASE').get(login)) {
      return res.status(409).json({ erro: 'Já existe um usuário com esse nome.' });
    }
    const info = db.prepare('INSERT INTO usuarios (login, senha_hash, role, senha_padrao) VALUES (?,?,?,1)')
      .run(login, bcrypt.hashSync(senha, 10), role);
    res.status(201).json({ id: Number(info.lastInsertRowid), login, role });
  });

  // Admin redefine a senha de alguém (fica marcada como temporária).
  r.put('/usuarios/:id/senha', verificarAdmin, (req, res) => {
    const senha = String(req.body?.senha || '');
    if (senha.length < 4) return res.status(400).json({ erro: 'A senha precisa ter ao menos 4 caracteres.' });
    const info = db.prepare('UPDATE usuarios SET senha_hash=?, senha_padrao=1 WHERE id=?')
      .run(bcrypt.hashSync(senha, 10), Number(req.params.id));
    if (!info.changes) return res.status(404).json({ erro: 'Usuário não encontrado.' });
    res.json({ ok: true });
  });

  r.delete('/usuarios/:id', verificarAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (id === req.usuario.id) return res.status(400).json({ erro: 'Você não pode apagar o próprio usuário.' });
    const alvo = db.prepare('SELECT role FROM usuarios WHERE id=?').get(id);
    if (!alvo) return res.status(404).json({ erro: 'Usuário não encontrado.' });
    db.prepare('DELETE FROM usuarios WHERE id=?').run(id);
    res.json({ ok: true });
  });

  return r;
};
