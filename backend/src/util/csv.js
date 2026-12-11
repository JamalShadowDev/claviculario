'use strict';

// CSV pensado para o Excel em português: separador ";" e BOM UTF-8 (acentos corretos).
function celula(valor) {
  if (valor === null || valor === undefined) return '';
  let texto = String(valor);
  // Evita que o Excel execute como fórmula um texto digitado pelo usuário (ex.: "=1+1").
  if (/^[=+\-@\t\r]/.test(texto)) texto = "'" + texto;
  if (/[";\r\n]/.test(texto)) texto = '"' + texto.replace(/"/g, '""') + '"';
  return texto;
}

// colunas: [{ titulo, campo }] ou [{ titulo, valor: (linha) => ... }]
function gerarCsv(colunas, linhas) {
  const cabecalho = colunas.map((c) => celula(c.titulo)).join(';');
  const corpo = linhas.map((linha) =>
    colunas.map((c) => celula(typeof c.valor === 'function' ? c.valor(linha) : linha[c.campo])).join(';')
  );
  return '﻿' + [cabecalho, ...corpo].join('\r\n') + '\r\n';
}

module.exports = { gerarCsv };
