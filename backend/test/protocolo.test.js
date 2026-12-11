'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseLinha } = require('../src/serial/protocolo');

test('linhas válidas', () => {
  assert.deepStrictEqual(parseLinha('CHAVE,3,0\r\n'), { tipo: 'CHAVE', indice: 3, presente: false });
  assert.deepStrictEqual(parseLinha('PORTA,1'), { tipo: 'PORTA', aberta: true });
  assert.deepStrictEqual(parseLinha('rfid,a1b2c3d4'), { tipo: 'RFID', uid: 'A1B2C3D4' });
  assert.deepStrictEqual(parseLinha('BOOT'), { tipo: 'BOOT' });
  const e = parseLinha('ESTADO,1111111111111110,1');
  assert.strictEqual(e.chaves[15], false);
  assert.strictEqual(e.portaAberta, true);
});

test('linhas corrompidas ou de debug são ignoradas', () => {
  for (const l of ['', 'CHAVE,16,1', 'CHAVE,-1,1', 'CHAVE,2,5', 'CHAVE,2', 'PORTA,2', 'RFID,xyz',
    'ESTADO,111,0', 'ESTADO,111111111111111x,0', 'Iniciando...', 'CHA']) {
    assert.strictEqual(parseLinha(l), null, l);
  }
});
