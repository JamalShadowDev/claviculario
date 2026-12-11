'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { montar } = require('./helpers');

async function cenario() {
  const t = await montar();
  t.admin = await t.login('admin', 'admin');
  t.visu = await t.login('visualizador', 'visualizador');
  await t.chamar('POST', '/api/rfid', { token: t.admin, corpo: { uid: 'aabbccdd', nome: 'Prof. Ana', ra: '123' } });
  await t.chamar('POST', '/api/rfid', { token: t.admin, corpo: { uid: '11223344' } });  // mestre, sem nome
  t.l = (x) => t.servico.processarLinha(x);
  return t;
}

test('primeira sincronização não gera eventos nem retiradas falsas', async () => {
  const t = await cenario();
  t.l('BOOT');
  t.l('ESTADO,1101111111111111,0');           // chave 3 (pos 2) fora
  const chaves = (await t.chamar('GET', '/api/chaves')).corpo;
  assert.strictEqual(chaves[2].status_atual, 'retirada');
  assert.strictEqual(chaves[0].status_atual, 'presente');
  const ev = (await t.chamar('GET', '/api/eventos', { token: t.admin })).corpo;
  assert.strictEqual(ev.length, 0);
  t.fechar();
});

test('fluxo completo: cartão, porta, retirada, devolução, fechamento', async () => {
  const t = await cenario();
  t.l(`ESTADO,${t.todas},0`);
  t.l('RFID,AABBCCDD');
  assert.deepStrictEqual(t.enviados, ['1']);
  t.relogio.t += 3000;
  t.l('PORTA,1');
  t.relogio.t += 5000;
  t.l('CHAVE,4,0');
  let chaves = (await t.chamar('GET', '/api/chaves')).corpo;
  assert.strictEqual(chaves[4].retirada_por_nome, 'Prof. Ana');
  assert.strictEqual(chaves[4].numero, 5);
  t.relogio.t += 4000;
  t.l('PORTA,0');
  t.relogio.t += 3_600_000;
  t.l('RFID,AABBCCDD'); t.l('PORTA,1'); t.l('CHAVE,4,1'); t.l('PORTA,0');
  chaves = (await t.chamar('GET', '/api/chaves')).corpo;
  assert.strictEqual(chaves[4].status_atual, 'presente');
  assert.strictEqual(chaves[4].retirada_por_nome, null);

  const logs = (await t.chamar('GET', '/api/logs/eventos', { token: t.admin })).corpo;
  assert.strictEqual(logs.total, 2);
  assert.deepStrictEqual(logs.linhas.map((l) => l.tipo), ['devolucao', 'retirada']);
  assert.strictEqual(logs.linhas[1].timestamp, '2026-11-13 12:00:08');
  const sess = (await t.chamar('GET', '/api/logs/sessoes', { token: t.admin })).corpo;
  assert.strictEqual(sess.total, 2);
  assert.strictEqual(sess.linhas[1].duracao_segundos, 9);
  t.fechar();
});

test('cartão desconhecido é negado e fica no log; porta sem cartão não identifica', async () => {
  const t = await cenario();
  t.l(`ESTADO,${t.todas},0`);
  t.l('RFID,DEADBEEF');
  assert.deepStrictEqual(t.enviados, ['0']);
  t.l('PORTA,1'); t.l('CHAVE,0,0');
  const c = (await t.chamar('GET', '/api/chaves')).corpo[0];
  assert.strictEqual(c.status_atual, 'retirada');
  assert.strictEqual(c.retirada_por_nome, null);
  const ac = (await t.chamar('GET', '/api/logs/acessos?autorizado=0', { token: t.admin })).corpo;
  assert.strictEqual(ac.total, 1);
  t.fechar();
});

test('janela do cartão expira e timeout de 10 min encerra a atribuição', async () => {
  const t = await cenario();
  t.l(`ESTADO,${t.todas},0`);
  t.l('RFID,AABBCCDD');
  t.relogio.t += 40_000;                       // passou dos 30 s
  t.l('PORTA,1'); t.l('CHAVE,1,0');
  assert.strictEqual((await t.chamar('GET', '/api/chaves')).corpo[1].retirada_por_nome, null);
  t.l('PORTA,0');

  t.l('RFID,AABBCCDD'); t.l('PORTA,1');
  t.relogio.t += 11 * 60_000;
  t.l('CHAVE,2,0');                            // depois do teto: sem atribuição
  assert.strictEqual((await t.chamar('GET', '/api/chaves')).corpo[2].retirada_por_nome, null);
  const s = (await t.chamar('GET', '/api/logs/sessoes', { token: t.admin })).corpo.linhas[0];
  assert.strictEqual(s.fechada_automaticamente, 1);
  assert.strictEqual(s.duracao_segundos, 600);
  t.fechar();
});

test('reset do Arduino durante retirada: não apaga titular; mudança perdida vira evento corrigido', async () => {
  const t = await cenario();
  t.l(`ESTADO,${t.todas},0`);
  t.l('RFID,AABBCCDD'); t.l('PORTA,1'); t.l('CHAVE,6,0'); t.l('PORTA,0');
  t.l('BOOT');
  t.l('ESTADO,1111111111111111,0');            // chave 7 voltou sem evento (perdido)
  t.l('ESTADO,1111110111111111,0');            // reboot: chave 7 (pos 6) segue fora -> sem evento novo
  const ev = (await t.chamar('GET', '/api/logs/eventos', { token: t.admin })).corpo.linhas;
  assert.deepStrictEqual(ev.map((e) => `${e.tipo}:${e.origem}`), ['retirada:sincronizacao', 'devolucao:sincronizacao', 'retirada:sensor'].reverse().reverse());
  t.fechar();
});

test('permissões: visualizador não acessa logs/rfid/renomear; limite de 30', async () => {
  const t = await cenario();
  assert.strictEqual((await t.chamar('GET', '/api/eventos')).status, 401);
  assert.strictEqual((await t.chamar('GET', '/api/logs/eventos', { token: t.visu })).status, 403);
  assert.strictEqual((await t.chamar('GET', '/api/rfid', { token: t.visu })).status, 403);
  assert.strictEqual((await t.chamar('PUT', '/api/chaves/1', { token: t.visu, corpo: { nome: 'X' } })).status, 403);
  t.l(`ESTADO,${t.todas},0`); t.l('RFID,AABBCCDD'); t.l('PORTA,1');
  for (let i = 0; i < 20; i++) { t.l('CHAVE,0,0'); t.l('CHAVE,0,1'); }
  const v = (await t.chamar('GET', '/api/eventos?limite=500', { token: t.visu })).corpo;
  assert.strictEqual(v.length, 30);
  assert.strictEqual('ra' in v[0], false);
  const a = (await t.chamar('GET', '/api/eventos?limite=500', { token: t.admin })).corpo;
  assert.strictEqual(a.length, 40);
  t.fechar();
});

test('renomear chave (laboratório) e validações', async () => {
  const t = await cenario();
  assert.strictEqual((await t.chamar('PUT', '/api/chaves/1', { token: t.admin, corpo: { nome: '  Lab   de Redes ' } })).status, 200);
  const c = (await t.chamar('GET', '/api/chaves')).corpo[0];
  assert.strictEqual(c.nome, 'Lab de Redes'); assert.strictEqual(c.numero, 1);
  assert.strictEqual((await t.chamar('PUT', '/api/chaves/2', { token: t.admin, corpo: { nome: 'lab de redes' } })).status, 409);
  assert.strictEqual((await t.chamar('PUT', '/api/chaves/2', { token: t.admin, corpo: { nome: '' } })).status, 400);
  assert.strictEqual((await t.chamar('PUT', '/api/chaves/999', { token: t.admin, corpo: { nome: 'Z' } })).status, 404);
  t.fechar();
});

test('modo cadastro: lê cartão sem abrir; leitura é consumida; cartões duplicados e remoção', async () => {
  const t = await cenario();
  await t.chamar('POST', '/api/rfid/modo-cadastro', { token: t.admin, corpo: { ativo: true } });
  t.l('RFID,CAFE0001');
  assert.deepStrictEqual(t.enviados, ['0']);
  const l1 = (await t.chamar('GET', '/api/rfid/modo-cadastro/ultima-leitura', { token: t.admin })).corpo;
  assert.strictEqual(l1.leitura.uid, 'CAFE0001'); assert.strictEqual(l1.leitura.existe, false);
  assert.strictEqual((await t.chamar('GET', '/api/rfid/modo-cadastro/ultima-leitura', { token: t.admin })).corpo.leitura, null);
  t.relogio.t += 4 * 60_000;                   // modo cadastro expira sozinho
  assert.strictEqual((await t.chamar('GET', '/api/rfid/modo-cadastro', { token: t.admin })).corpo.ativo, false);
  assert.strictEqual((await t.chamar('POST', '/api/rfid', { token: t.admin, corpo: { uid: 'AABBCCDD' } })).status, 409);
  assert.strictEqual((await t.chamar('POST', '/api/rfid', { token: t.admin, corpo: { uid: 'ZZ' } })).status, 400);
  const novo = await t.chamar('POST', '/api/rfid', { token: t.admin, corpo: { uid: 'CAFE0001' } });
  const del = (await t.chamar('DELETE', `/api/rfid/${novo.corpo.id}`, { token: t.admin })).corpo;
  assert.strictEqual(del.desativado, false);
  t.fechar();
});

test('cartão com histórico é desativado, não apagado, e deixa de abrir', async () => {
  const t = await cenario();
  t.l('RFID,AABBCCDD');
  const lista = (await t.chamar('GET', '/api/rfid', { token: t.admin })).corpo;
  const ana = lista.find((c) => c.uid_rfid === 'AABBCCDD');
  assert.strictEqual((await t.chamar('DELETE', `/api/rfid/${ana.id}`, { token: t.admin })).corpo.desativado, true);
  t.l('RFID,AABBCCDD');
  assert.deepStrictEqual(t.enviados, ['1', '0']);
  t.fechar();
});

test('senhas e usuários', async () => {
  const t = await cenario();
  assert.strictEqual((await t.chamar('POST', '/api/auth/login', { corpo: { login: 'admin', senha: 'errada' } })).status, 401);
  assert.strictEqual((await t.chamar('POST', '/api/auth/senha', { token: t.admin, corpo: { atual: 'x', nova: 'novasenha' } })).status, 400);
  assert.strictEqual((await t.chamar('POST', '/api/auth/senha', { token: t.admin, corpo: { atual: 'admin', nova: 'novasenha' } })).status, 200);
  assert.ok(await t.login('admin', 'novasenha'));
  assert.strictEqual((await t.chamar('GET', '/api/auth/me', { token: t.admin })).corpo.senhaPadrao, false);
  const u = await t.chamar('POST', '/api/auth/usuarios', { token: t.admin, corpo: { login: 'aluno1', senha: 'abcd' } });
  assert.strictEqual(u.status, 201);
  assert.strictEqual((await t.chamar('DELETE', `/api/auth/usuarios/${u.corpo.id}`, { token: t.admin })).status, 200);
  assert.strictEqual((await t.chamar('GET', '/api/auth/me', { token: await t.login('aluno1', 'abcd') })).status, 401);
  t.fechar();
});

test('CSV: BOM, separador ; e proteção contra fórmula', async () => {
  const t = await cenario();
  await t.chamar('POST', '/api/rfid', { token: t.admin, corpo: { uid: 'BEEF0001', nome: '=1+1;"x"' } });
  t.l('RFID,BEEF0001'); t.l('RFID,BEEF0001');
  const raw = await fetch(t.base + "/api/logs/acessos?formato=csv", { headers: { Authorization: `Bearer ${t.admin}` } });
  assert.strictEqual(raw.status, 200);
  const bytes = new Uint8Array(await raw.arrayBuffer());
  assert.deepStrictEqual([...bytes.slice(0, 3)], [0xEF, 0xBB, 0xBF]);   // BOM UTF-8
  const texto = new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
  assert.ok(texto.includes("Data/hora;UID lido"));
  assert.ok(texto.includes(`"'=1+1;""x"""`));
  assert.strictEqual((await t.chamar('GET', '/api/logs/acessos?de=2026-13', { token: t.admin })).status, 400);
  assert.strictEqual((await t.chamar('GET', '/api/logs/invalido', { token: t.admin })).status, 404);
  t.fechar();
});

test('status: online/offline e porta', async () => {
  const t = await cenario();
  assert.strictEqual((await t.chamar('GET', '/api/status')).corpo.arduinoOnline, false);
  t.l(`ESTADO,${t.todas},0`); t.l('RFID,AABBCCDD'); t.l('PORTA,1');
  const s = (await t.chamar('GET', '/api/status')).corpo;
  assert.strictEqual(s.arduinoOnline, true); assert.strictEqual(s.portaAberta, true);
  assert.strictEqual(s.sessao.professor, 'Prof. Ana');
  t.relogio.t += 120_000;
  assert.strictEqual((await t.chamar('GET', '/api/status')).corpo.arduinoOnline, false);
  t.fechar();
});
