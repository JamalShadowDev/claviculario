'use strict';
const config = require('./config');
const { abrirBanco } = require('./db/db');
const { criarServico } = require('./serial/servico');
const { iniciarSerial } = require('./serial/serialReader');
const { criarApp } = require('./app');
const { formatarBrasilia } = require('./util/tempo');

const log = (m) => console.log(`[${formatarBrasilia()}] ${m}`);

const db = abrirBanco(config.DB_PATH);
let serial = null;
const servico = criarServico(db, { enviar: (t) => serial && serial.enviar(t), log });

if (config.SERIAL_PORT) {
  serial = iniciarSerial({ caminho: config.SERIAL_PORT, baud: config.SERIAL_BAUD, servico, log });
} else {
  log('SERIAL_PORT vazio: rodando só a API (sem Arduino).');
}

const timer = setInterval(() => servico.verificarTimeouts(), 5000);

const app = criarApp(db, servico);
const http = app.listen(config.PORT, '0.0.0.0', () => log(`Painel em http://localhost:${config.PORT}`));

function encerrar() {
  clearInterval(timer);
  if (serial) serial.fechar();
  http.close(() => { db.close(); process.exit(0); });
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGINT', encerrar);
process.on('SIGTERM', encerrar);
