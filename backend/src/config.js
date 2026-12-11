'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'craviculario.db');

function inteiro(nome, padrao) {
  const n = parseInt(process.env[nome], 10);
  return Number.isFinite(n) && n > 0 ? n : padrao;
}

// Chave de assinatura dos logins: variável de ambiente ou arquivo persistente.
function carregarSegredo() {
  const env = process.env.JWT_SECRET;
  if (env && env !== 'troque_essa_chave_em_producao') return env;

  if (DB_PATH === ':memory:') return crypto.randomBytes(32).toString('hex');

  const dir = path.dirname(path.resolve(DB_PATH));
  fs.mkdirSync(dir, { recursive: true });
  const arquivo = path.join(dir, 'jwt.secret');
  if (fs.existsSync(arquivo)) return fs.readFileSync(arquivo, 'utf8').trim();

  const segredo = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(arquivo, segredo, { mode: 0o600 });
  return segredo;
}

module.exports = {
  PORT: inteiro('PORT', 3000),
  DB_PATH,
  JWT_SECRET: carregarSegredo(),
  SERIAL_PORT: process.env.SERIAL_PORT || '',
  SERIAL_BAUD: inteiro('SERIAL_BAUD', 9600),

  // Porta aberta: por quanto tempo as retiradas continuam atribuídas a quem passou o cartão.
  SESSAO_TIMEOUT_MS: inteiro('SESSAO_TIMEOUT_MIN', 10) * 60 * 1000,
  // Tempo entre o cartão autorizado e a porta abrir de fato para vincular os dois.
  JANELA_CARTAO_MS: 30 * 1000,
  // O modo cadastro de cartões se desliga sozinho após esse tempo sem uso.
  CADASTRO_TIMEOUT_MS: 3 * 60 * 1000,
  // Sem nenhuma mensagem do Arduino por esse tempo = considerado offline (ele manda ESTADO a cada 30 s).
  ARDUINO_OFFLINE_MS: 90 * 1000,
};
