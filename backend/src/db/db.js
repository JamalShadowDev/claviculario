'use strict';
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');

const TOTAL_CHAVES = 16;

function colunas(db, tabela) {
  return db.prepare(`PRAGMA table_info(${tabela})`).all().map((c) => c.name);
}

// Adiciona a coluna só se ela ainda não existir (migração idempotente: pode rodar a cada boot).
function garantirColuna(db, tabela, coluna, definicao) {
  if (!colunas(db, tabela).includes(coluna)) {
    db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${definicao}`);
  }
}

function migrar(db) {
  garantirColuna(db, 'usuarios', 'role', "TEXT NOT NULL DEFAULT 'visualizador'");
  garantirColuna(db, 'usuarios', 'senha_padrao', 'INTEGER NOT NULL DEFAULT 0');
  garantirColuna(db, 'rfid_ids', 'ra', 'TEXT');
  garantirColuna(db, 'rfid_ids', 'ativo', 'INTEGER NOT NULL DEFAULT 1');
  garantirColuna(db, 'rfid_ids', 'criado_em', 'TEXT');
  garantirColuna(db, 'chaves', 'retirada_por', 'INTEGER');
  garantirColuna(db, 'chaves', 'retirada_em', 'TEXT');
  garantirColuna(db, 'chaves', 'sincronizada', 'INTEGER NOT NULL DEFAULT 0');
  garantirColuna(db, 'eventos', 'sessao_id', 'INTEGER');
  garantirColuna(db, 'eventos', 'origem', "TEXT NOT NULL DEFAULT 'sensor'");
  garantirColuna(db, 'sessoes_porta', 'expirou_ts', 'TEXT');
  garantirColuna(db, 'sessoes_porta', 'encerramento', 'TEXT');

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_eventos_ts ON eventos(timestamp DESC);
    CREATE INDEX IF NOT EXISTS idx_eventos_chave ON eventos(chave_id);
    CREATE INDEX IF NOT EXISTS idx_eventos_rfid ON eventos(rfid_id);
    CREATE INDEX IF NOT EXISTS idx_sessoes_abertura ON sessoes_porta(abertura_ts DESC);
    CREATE INDEX IF NOT EXISTS idx_acessos_ts ON acessos_rfid(timestamp DESC);
  `);
}

function semear(db) {
  const hash = (s) => bcrypt.hashSync(s, 10);

  if (db.prepare('SELECT COUNT(*) n FROM usuarios').get().n === 0) {
    const ins = db.prepare('INSERT INTO usuarios (login, senha_hash, role, senha_padrao) VALUES (?, ?, ?, 1)');
    ins.run('admin', hash('admin'), 'admin');
    ins.run('visualizador', hash('visualizador'), 'visualizador');
  }

  const existentes = new Set(db.prepare('SELECT uid_fisico FROM chaves').all().map((c) => c.uid_fisico));
  const insChave = db.prepare('INSERT INTO chaves (nome, uid_fisico) VALUES (?, ?)');
  for (let i = 0; i < TOTAL_CHAVES; i++) {
    if (!existentes.has(i)) insChave.run(`Chave ${i + 1}`, i);
  }
}

function abrirBanco(caminho) {
  if (caminho !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(caminho)), { recursive: true });
  const db = new Database(caminho);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  migrar(db);
  semear(db);
  return db;
}

module.exports = { abrirBanco, TOTAL_CHAVES };
