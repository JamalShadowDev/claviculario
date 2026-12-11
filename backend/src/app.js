'use strict';
const path = require('path');
const express = require('express');
const { criarAuth } = require('./middleware/auth');

function criarApp(db, servico) {
  const app = express();
  const auth = criarAuth(db);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '50kb' }));

  app.use('/api/auth', require('./routes/auth')(db, auth));
  app.use('/api/chaves', require('./routes/chaves')(db, auth));
  app.use('/api/eventos', require('./routes/eventos')(db, auth));
  app.use('/api/logs', require('./routes/logs')(db, auth));
  app.use('/api/rfid', require('./routes/rfid')(db, auth, servico));
  app.use('/api/status', require('./routes/status')(servico));

  app.use('/api', (req, res) => res.status(404).json({ erro: 'Rota não encontrada.' }));
  app.use(express.static(path.join(__dirname, '..', '..', 'frontend')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ erro: 'JSON inválido.' });
    console.error(err);
    res.status(500).json({ erro: 'Erro interno.' });
  });
  return app;
}

module.exports = { criarApp };
