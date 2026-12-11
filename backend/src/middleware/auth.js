'use strict';
const jwt = require('jsonwebtoken');
const config = require('../config');

// Fábrica: precisa do db para conferir se o usuário ainda existe e qual o papel atual dele
// (assim apagar um usuário ou mudar o papel vale na hora, sem esperar o token vencer).
function criarAuth(db) {
  const buscar = db.prepare('SELECT id, login, role FROM usuarios WHERE id = ?');

  function ler(req) {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    if (!token) return null;
    try {
      const dec = jwt.verify(token, config.JWT_SECRET);
      return buscar.get(dec.id) || null;
    } catch {
      return null;
    }
  }

  function verificarToken(req, res, next) {
    const u = ler(req);
    if (!u) return res.status(401).json({ erro: 'Sessão inválida ou expirada. Entre novamente.' });
    req.usuario = u;
    next();
  }

  function verificarAdmin(req, res, next) {
    verificarToken(req, res, () => {
      if (req.usuario.role !== 'admin') return res.status(403).json({ erro: 'Apenas administradores.' });
      next();
    });
  }

  function assinar(u) {
    return jwt.sign({ id: u.id, login: u.login, role: u.role }, config.JWT_SECRET, { expiresIn: '8h' });
  }

  return { verificarToken, verificarAdmin, assinar };
}

module.exports = { criarAuth };
