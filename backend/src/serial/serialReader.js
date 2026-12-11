'use strict';
const { SerialPort } = require('serialport');
const { ReadlineParser } = require('@serialport/parser-readline');

// Liga a porta serial ao serviço, reconectando sozinho se o cabo for tirado.
function iniciarSerial({ caminho, baud, servico, log = console.log }) {
  let porta = null;
  let parar = false;
  let timer = null;

  function agendarReconexao() {
    if (parar || timer) return;
    timer = setTimeout(() => { timer = null; conectar(); }, 5000);
  }

  function conectar() {
    if (parar) return;
    porta = new SerialPort({ path: caminho, baudRate: baud, autoOpen: false });
    const parser = porta.pipe(new ReadlineParser({ delimiter: '\n' }));
    parser.on('data', (linha) => {
      try { servico.processarLinha(linha); } catch (e) { log(`Erro ao processar "${linha}": ${e.message}`); }
    });
    porta.on('error', (e) => log(`Serial: ${e.message}`));
    porta.on('close', () => { log('Serial desconectada, tentando de novo em 5 s'); agendarReconexao(); });
    porta.open((e) => {
      if (e) { log(`Não abriu ${caminho}: ${e.message}`); agendarReconexao(); }
      else log(`Serial aberta em ${caminho} (${baud} baud)`);
    });
  }

  conectar();

  return {
    enviar(texto) {
      if (porta && porta.isOpen) porta.write(texto + '\n');
    },
    fechar() {
      parar = true;
      if (timer) clearTimeout(timer);
      if (porta && porta.isOpen) porta.close();
    },
  };
}

module.exports = { iniciarSerial };
