-- Esquema v3 do claviculário. Tudo é "IF NOT EXISTS": num banco antigo as tabelas já existem e
-- as colunas novas são adicionadas por db.js (migração idempotente).

CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  login TEXT NOT NULL UNIQUE,
  senha_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'visualizador' CHECK (role IN ('admin', 'visualizador')),
  senha_padrao INTEGER NOT NULL DEFAULT 0,   -- 1 = ainda usa a senha inicial/temporária
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Cartões RFID. nome e RA são opcionais (cartão mestre da portaria, por exemplo).
CREATE TABLE IF NOT EXISTS rfid_ids (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid_rfid TEXT NOT NULL UNIQUE,
  nome_professor TEXT,
  ra TEXT,
  ativo INTEGER NOT NULL DEFAULT 1,
  criado_em TEXT
);

-- Chaves. uid_fisico é a posição física (0-15): posição 0 = chave/LED 1.
-- nome é o nome do laboratório, editável pelo admin.
CREATE TABLE IF NOT EXISTS chaves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  uid_fisico INTEGER NOT NULL UNIQUE,
  status_atual TEXT NOT NULL DEFAULT 'presente' CHECK (status_atual IN ('presente', 'retirada')),
  retirada_por INTEGER REFERENCES rfid_ids(id),   -- com quem está agora (NULL = presente ou sem identificação)
  retirada_em TEXT,
  sincronizada INTEGER NOT NULL DEFAULT 0          -- 0 = ainda não recebeu o estado real do Arduino
);

-- Log permanente de retiradas e devoluções.
-- origem: 'sensor' (mudança vista pelo Arduino) ou 'sincronizacao' (correção após reset/queda).
CREATE TABLE IF NOT EXISTS eventos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chave_id INTEGER NOT NULL REFERENCES chaves(id),
  rfid_id INTEGER REFERENCES rfid_ids(id),
  sessao_id INTEGER,
  tipo TEXT NOT NULL CHECK (tipo IN ('retirada', 'devolucao')),
  origem TEXT NOT NULL DEFAULT 'sensor',
  timestamp TEXT NOT NULL
);

-- Cada abertura de porta. encerramento: 'sensor' | 'timeout' | 'sincronizacao' | 'reinicio'.
-- NULL em fechamento_ts = porta ainda aberta.
CREATE TABLE IF NOT EXISTS sessoes_porta (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rfid_id INTEGER REFERENCES rfid_ids(id),
  abertura_ts TEXT,
  fechamento_ts TEXT,
  duracao_segundos INTEGER,
  fechada_automaticamente INTEGER NOT NULL DEFAULT 0,
  expirou_ts TEXT,
  encerramento TEXT
);

-- Toda leitura de cartão (fora do modo cadastro), autorizada ou não.
CREATE TABLE IF NOT EXISTS acessos_rfid (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid_lido TEXT NOT NULL,
  rfid_id INTEGER REFERENCES rfid_ids(id),
  autorizado INTEGER NOT NULL,
  timestamp TEXT NOT NULL
);
