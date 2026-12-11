'use strict';
const express = require('express');

module.exports = function statusRoutes(servico) {
  const r = express.Router();
  r.get('/', (req, res) => res.json(servico.status()));
  return r;
};
