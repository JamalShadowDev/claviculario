'use strict';

// Linhas que o Arduino envia (uma por linha, texto, terminadas em \n):
//   BOOT                       placa (re)iniciou
//   ESTADO,<16 bits>,<porta>   estado completo a cada ~30 s e logo após o boot.
//                              bit i = 1 chave i+1 presente, 0 ausente; porta 1 = aberta
//   CHAVE,<i>,<0|1>            mudança de uma chave (i = 0..15; 1 = presente)
//   PORTA,<0|1>                mudança do sensor de porta (1 = aberta)
//   RFID,<UID hex>             cartão lido
//   SYNC,<i>,<0|1>             formato antigo do boot (ainda aceito)
// Resposta do backend a RFID: linha "1" (abrir) ou "0" (negar).
// Qualquer outra linha (debug do firmware) é ignorada.

const TOTAL_CHAVES = 16;

function ehBit(v) {
  return v === '0' || v === '1';
}

function parseLinha(bruta) {
  const linha = String(bruta || '').replace(/[\r\n]/g, '').trim();
  if (!linha) return null;
  const p = linha.split(',').map((s) => s.trim());
  const tipo = p[0].toUpperCase();

  switch (tipo) {
    case 'BOOT':
      return { tipo: 'BOOT' };

    case 'ESTADO': {
      const bits = p[1] || '';
      if (bits.length !== TOTAL_CHAVES || !/^[01]+$/.test(bits) || !ehBit(p[2])) return null;
      return { tipo: 'ESTADO', chaves: bits.split('').map((b) => b === '1'), portaAberta: p[2] === '1' };
    }

    case 'CHAVE':
    case 'SYNC': {
      const i = Number(p[1]);
      if (!Number.isInteger(i) || i < 0 || i >= TOTAL_CHAVES || !ehBit(p[2])) return null;
      return { tipo, indice: i, presente: p[2] === '1' };
    }

    case 'PORTA':
      if (!ehBit(p[1])) return null;
      return { tipo: 'PORTA', aberta: p[1] === '1' };

    case 'RFID': {
      const uid = (p[1] || '').toUpperCase();
      if (!/^[0-9A-F]{4,20}$/.test(uid)) return null;
      return { tipo: 'RFID', uid };
    }

    default:
      return null;
  }
}

module.exports = { parseLinha, TOTAL_CHAVES };
