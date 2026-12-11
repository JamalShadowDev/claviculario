'use strict';

// Todos os horários do banco ficam em horário de Brasília (UTC-3 fixo; o Brasil não tem mais horário
// de verão), no formato "AAAA-MM-DD HH:MM:SS". Assim não dependem do fuso do sistema/container.
const TRES_HORAS_MS = 3 * 60 * 60 * 1000;

function formatarBrasilia(ms = Date.now()) {
  return new Date(ms - TRES_HORAS_MS).toISOString().slice(0, 19).replace('T', ' ');
}

// "AAAA-MM-DD HH:MM:SS" (Brasília) -> milissegundos desde 1970 (UTC). NaN se inválido.
function lerBrasilia(texto) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(String(texto || ''));
  if (!m) return NaN;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] + 3, +m[5], +m[6]);
}

module.exports = { formatarBrasilia, lerBrasilia };
