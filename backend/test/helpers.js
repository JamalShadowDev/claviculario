'use strict';
process.env.DB_PATH = ':memory:';
const { abrirBanco } = require('../src/db/db');
const { criarServico } = require('../src/serial/servico');
const { criarApp } = require('../src/app');

async function montar() {
  const relogio = { t: Date.UTC(2026, 10, 13, 15, 0, 0) };   // 12:00 em Brasília
  const enviados = [];
  const db = abrirBanco(':memory:');
  const servico = criarServico(db, { enviar: (t) => enviados.push(t), agora: () => relogio.t });
  const app = criarApp(db, servico);
  const server = await new Promise((ok) => { const s = app.listen(0, () => ok(s)); });
  server.unref();
  const base = `http://127.0.0.1:${server.address().port}`;

  async function chamar(metodo, rota, { token, corpo } = {}) {
    const r = await fetch(base + rota, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    const tipo = r.headers.get('content-type') || '';
    return { status: r.status, corpo: tipo.includes('json') ? await r.json() : await r.text() };
  }
  async function login(l, s) { return (await chamar('POST', '/api/auth/login', { corpo: { login: l, senha: s } })).corpo.token; }
  const todas = '1'.repeat(16);
  return { base, db, servico, relogio, enviados, chamar, login, todas, fechar: () => { server.closeAllConnections(); server.close(); db.close(); } };
}
module.exports = { montar };
