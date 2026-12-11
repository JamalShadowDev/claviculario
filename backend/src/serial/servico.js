'use strict';
const config = require('../config');
const { parseLinha } = require('./protocolo');
const { formatarBrasilia, lerBrasilia } = require('../util/tempo');

// Toda a regra de negócio do claviculário. Não conhece a porta serial: recebe linhas e
// responde por `enviar(texto)`. Assim dá para testar simulando o Arduino.
function criarServico(db, { enviar = () => {}, agora = () => Date.now(), log = () => {} } = {}) {
  const q = {
    chaves: db.prepare('SELECT * FROM chaves ORDER BY uid_fisico'),
    chavePorPos: db.prepare('SELECT * FROM chaves WHERE uid_fisico = ?'),
    setChave: db.prepare('UPDATE chaves SET status_atual=?, retirada_por=?, retirada_em=?, sincronizada=1 WHERE id=?'),
    silenciosa: db.prepare('UPDATE chaves SET status_atual=?, retirada_por=?, retirada_em=?, sincronizada=1 WHERE id=?'),
    evento: db.prepare('INSERT INTO eventos (chave_id, rfid_id, sessao_id, tipo, origem, timestamp) VALUES (?,?,?,?,?,?)'),
    cartao: db.prepare('SELECT * FROM rfid_ids WHERE uid_rfid = ?'),
    acesso: db.prepare('INSERT INTO acessos_rfid (uid_lido, rfid_id, autorizado, timestamp) VALUES (?,?,?,?)'),
    abrirSessao: db.prepare('INSERT INTO sessoes_porta (rfid_id, abertura_ts) VALUES (?, ?)'),
    fecharSessao: db.prepare(`UPDATE sessoes_porta SET fechamento_ts=?, duracao_segundos=?, fechada_automaticamente=?,
                              expirou_ts=?, encerramento=? WHERE id=?`),
    vincularSessao: db.prepare('UPDATE sessoes_porta SET rfid_id=? WHERE id=?'),
    sessaoAberta: db.prepare('SELECT * FROM sessoes_porta WHERE fechamento_ts IS NULL ORDER BY id DESC'),
    nomeCartao: db.prepare('SELECT nome_professor, ra FROM rfid_ids WHERE id=?'),
  };

  const estado = {
    ultimoContato: null,
    portaAberta: false,
    pendente: null,   // { rfidId, ate }  cartão autorizado esperando a porta abrir
    sessao: null,     // { id, rfidId, aberturaMs }  porta aberta e quem a abriu
    cadastro: { ativo: false, ate: 0, ultima: null },
  };

  // Ao subir o servidor, qualquer sessão que ficou "aberta" no banco é de antes do reinício.
  function limparSessoesOrfas() {
    const ts = formatarBrasilia(agora());
    for (const s of q.sessaoAberta.all()) {
      q.fecharSessao.run(ts, null, 1, ts, 'reinicio', s.id);
    }
  }
  limparSessoesOrfas();

  // ---------- sessões de porta ----------
  function abrirSessao(rfidId) {
    const ts = formatarBrasilia(agora());
    const r = q.abrirSessao.run(rfidId, ts);
    estado.sessao = { id: Number(r.lastInsertRowid), rfidId, aberturaMs: agora() };
    estado.pendente = null;
    log(`Porta aberta (sessão ${estado.sessao.id}, cartão ${rfidId ?? 'sem cartão'})`);
  }

  function encerrarSessao(motivo) {
    if (!estado.sessao) return;
    const s = estado.sessao;
    const automatica = motivo === 'timeout';
    const fimMs = automatica ? s.aberturaMs + config.SESSAO_TIMEOUT_MS : agora();
    const ts = formatarBrasilia(fimMs);
    const duracao = Math.max(0, Math.round((fimMs - s.aberturaMs) / 1000));
    q.fecharSessao.run(ts, duracao, automatica ? 1 : 0, automatica ? ts : null, motivo, s.id);
    estado.sessao = null;
    log(`Sessão ${s.id} encerrada (${motivo}, ${duracao}s)`);
  }

  // Sessão aberta há mais que o teto: deixa de atribuir retiradas a esse professor.
  function verificarTimeouts() {
    if (estado.pendente && agora() > estado.pendente.ate) estado.pendente = null;
    if (estado.sessao && agora() - estado.sessao.aberturaMs > config.SESSAO_TIMEOUT_MS) encerrarSessao('timeout');
    if (estado.cadastro.ativo && agora() > estado.cadastro.ate) estado.cadastro.ativo = false;
  }

  // ---------- chaves ----------
  function registrarMudanca(chave, presente, origem) {
    const ts = formatarBrasilia(agora());
    const rfidId = estado.sessao ? estado.sessao.rfidId : null;
    const sessaoId = estado.sessao ? estado.sessao.id : null;
    if (presente) {
      q.setChave.run('presente', null, null, chave.id);
      q.evento.run(chave.id, rfidId, sessaoId, 'devolucao', origem, ts);
    } else {
      q.setChave.run('retirada', rfidId, ts, chave.id);
      q.evento.run(chave.id, rfidId, sessaoId, 'retirada', origem, ts);
    }
  }

  // Aplica o estado real de uma chave. Retorna true se gerou evento.
  function aplicarChave(indice, presente, origem) {
    const chave = q.chavePorPos.get(indice);
    if (!chave) return false;
    const statusNovo = presente ? 'presente' : 'retirada';

    if (chave.status_atual === statusNovo) {
      // Mesmo estado. Só marca como sincronizada (sem evento, sem apagar quem está com a chave).
      if (!chave.sincronizada) q.silenciosa.run(chave.status_atual, chave.retirada_por, chave.retirada_em, chave.id);
      return false;
    }
    // Chave nunca sincronizada via ESTADO/SYNC: o banco só tem o padrão ("presente"), então a
    // primeira leitura não é uma retirada de verdade: grava o estado sem gerar evento.
    if (!chave.sincronizada && origem === 'sincronizacao') {
      q.silenciosa.run(statusNovo, null, null, chave.id);
      return false;
    }
    registrarMudanca(chave, presente, origem);
    return true;
  }

  function aplicarPorta(aberta, origem) {
    estado.portaAberta = aberta;
    if (aberta) {
      if (estado.sessao) return;
      const pend = estado.pendente && agora() <= estado.pendente.ate ? estado.pendente.rfidId : null;
      abrirSessao(pend);
    } else {
      encerrarSessao(origem === 'sensor' ? 'sensor' : 'sincronizacao');
      estado.pendente = null;
    }
  }

  // ---------- RFID ----------
  function tratarRfid(uid) {
    const ts = formatarBrasilia(agora());

    if (estado.cadastro.ativo) {
      const c = q.cartao.get(uid);
      estado.cadastro.ultima = { uid, existe: !!c, nome: c ? c.nome_professor : null, ts, ms: agora() };
      estado.cadastro.ate = agora() + config.CADASTRO_TIMEOUT_MS;
      enviar('0');   // cadastrar nunca abre a porta
      return;
    }

    const c = q.cartao.get(uid);
    const autorizado = !!(c && c.ativo);
    q.acesso.run(uid, c ? c.id : null, autorizado ? 1 : 0, ts);

    if (autorizado) {
      estado.pendente = { rfidId: c.id, ate: agora() + config.JANELA_CARTAO_MS };
      // Porta já está aberta sem ninguém identificado: o cartão passa a responder por ela.
      if (estado.sessao && estado.sessao.rfidId == null) {
        estado.sessao.rfidId = c.id;
        q.vincularSessao.run(c.id, estado.sessao.id);
      }
    }
    enviar(autorizado ? '1' : '0');
  }

  // ---------- entrada ----------
  function processarLinha(bruta) {
    const msg = parseLinha(bruta);
    if (!msg) {
      if (String(bruta || '').trim()) log(`[arduino] ${String(bruta).trim()}`);
      return null;
    }
    estado.ultimoContato = agora();
    verificarTimeouts();

    switch (msg.tipo) {
      case 'BOOT':
        log('Arduino (re)iniciou');
        break;
      case 'ESTADO':
        // Porta primeiro, para as correções de chave já saírem atribuídas à sessão certa.
        aplicarPorta(msg.portaAberta, 'sincronizacao');
        msg.chaves.forEach((presente, i) => aplicarChave(i, presente, 'sincronizacao'));
        break;
      case 'SYNC':
        aplicarChave(msg.indice, msg.presente, 'sincronizacao');
        break;
      case 'CHAVE':
        aplicarChave(msg.indice, msg.presente, 'sensor');
        break;
      case 'PORTA':
        aplicarPorta(msg.aberta, 'sensor');
        break;
      case 'RFID':
        tratarRfid(msg.uid);
        break;
    }
    return msg;
  }

  // ---------- modo cadastro ----------
  function definirCadastro(ativo) {
    estado.cadastro.ativo = !!ativo;
    estado.cadastro.ate = ativo ? agora() + config.CADASTRO_TIMEOUT_MS : 0;
    if (ativo) estado.cadastro.ultima = null;
    return statusCadastro();
  }

  function statusCadastro() {
    verificarTimeouts();
    return { ativo: estado.cadastro.ativo };
  }

  // Devolve a leitura uma vez só (consumida), para o painel não repetir o mesmo cartão.
  function ultimaLeituraCadastro() {
    verificarTimeouts();
    const l = estado.cadastro.ultima;
    estado.cadastro.ultima = null;
    return { ativo: estado.cadastro.ativo, leitura: l ? { uid: l.uid, existe: l.existe, nome: l.nome, timestamp: l.ts } : null };
  }

  // ---------- status para o painel ----------
  function status() {
    verificarTimeouts();
    let sessao = null;
    if (estado.sessao) {
      const c = estado.sessao.rfidId ? q.nomeCartao.get(estado.sessao.rfidId) : null;
      sessao = {
        id: estado.sessao.id,
        professor: c ? c.nome_professor || 'Cartão sem nome' : null,
        segundos: Math.round((agora() - estado.sessao.aberturaMs) / 1000),
      };
    }
    return {
      arduinoOnline: estado.ultimoContato !== null && agora() - estado.ultimoContato < config.ARDUINO_OFFLINE_MS,
      ultimoContato: estado.ultimoContato ? formatarBrasilia(estado.ultimoContato) : null,
      portaAberta: estado.portaAberta,
      sessao,
      modoCadastro: estado.cadastro.ativo,
    };
  }

  return { processarLinha, verificarTimeouts, definirCadastro, statusCadastro, ultimaLeituraCadastro, status, _estado: estado };
}

module.exports = { criarServico };
