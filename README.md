# Claviculário

Controle de chaves de laboratórios: Arduino Mega + sensores nas chaves + leitor RFID RC522 + tranca elétrica,
com backend Node.js (Express + SQLite) e painel web.

## Como rodar

```bash
cd backend
npm install
cp .env.example .env      # ajuste SERIAL_PORT (ex.: /dev/ttyUSB0 ou /dev/ttyACM0)
npm start                 # painel em http://localhost:3000 (na rede: http://IP-DO-PC:3000)
npm test                  # testes do backend (simulam o Arduino)
```

Sem `SERIAL_PORT` o servidor sobe só a API (útil para testar o painel). Feche o Monitor Serial da IDE do
Arduino antes de iniciar: só um programa pode usar a porta.

**Banco existente:** o servidor migra o banco automaticamente ao iniciar (colunas novas, sem apagar dados).
Faça uma cópia de `backend/data/craviculario.db` antes da primeira vez.

## Perfis de acesso

| Perfil | O que vê/faz |
|---|---|
| Sem login | Quadro de chaves e situação da porta |
| Visualização | Quadro + últimas 30 movimentações (sem RA) |
| Administrador | Tudo: renomear chaves (laboratórios), cartões RFID, logs completos com filtros e CSV, usuários |

Usuários iniciais: `admin` / `admin` e `visualizador` / `visualizador`. São senhas de teste: troque
(botão "Trocar senha") antes de usar de verdade. O painel Usuários mostra quem ainda está com senha temporária.

## Nomes dos laboratórios

Como admin, clique no lápis de cada chave no painel. O número físico (1 a 16) é fixo e aparece sempre ao lado
do nome, entre parênteses.

## Mapa de ligações (Arduino Mega 2560)

| Função | Pino | Observações |
|---|---|---|
| Chaves 1 a 10 | 22, 23, 24, 25, 26, 27, 28, 29, 30, 31 | `INPUT_PULLUP`, contato para GND |
| Chave 11 | 33 | pinos 11 e 12 estão trocados de propósito |
| Chave 12 | 32 | |
| Chaves 13 a 16 | 34, 35, 36, 37 | |
| Sensor de porta (reed) | 46 | fechada = LOW |
| Relé da tranca | 48 | ativo em LOW; tranca liberada 7,5 s |
| RC522 RST | 49 | |
| RC522 MISO / MOSI / SCK | 50 / 51 / 52 | SPI do Mega |
| RC522 SDA (SS) | 53 | |
| RC522 alimentação | 3,3 V | nunca em 5 V |

Polaridade das chaves: o firmware considera "presente" o nível LOW (circuito atual) (`CHAVE_PRESENTE_NIVEL`). Se no seu
circuito for o contrário, troque essa constante no topo do `.ino`.

## Protocolo serial (9600 baud, texto, uma linha por mensagem)

| Direção | Mensagem | Significado |
|---|---|---|
| Arduino → PC | `BOOT` | placa reiniciou |
| | `ESTADO,<16 bits>,<porta>` | estado completo: boot, +1 s, +3 s, +10 s e a cada 30 s |
| | `CHAVE,<0..15>,<0\|1>` | chave mudou (1 = presente) |
| | `PORTA,<0\|1>` | porta mudou (1 = aberta) |
| | `RFID,<UID hex>` | cartão lido |
| PC → Arduino | `1` / `0` | abrir tranca / negar |

O `ESTADO` periódico corrige qualquer mensagem perdida: se o banco diverge do que o Arduino vê, o servidor
registra um evento com origem "Correção automática".

## Regras de negócio

- Cartão autorizado: o servidor responde `1` e guarda o cartão por 30 s esperando a porta abrir.
- Porta abriu: começa uma sessão atribuída a esse cartão. Retiradas e devoluções durante a sessão vão para o professor.
- A sessão termina quando a porta fecha ou após 10 min (`SESSAO_TIMEOUT_MIN`); passado o teto, movimentações ficam "sem identificação".
- Porta aberta sem cartão: sessão sem identificação (aparece nos logs).
- Cartão desconhecido ou desativado: negado e registrado em "Leituras de cartão".
- Cadastro de cartão pelo painel (Cartões → Cadastrar novo cartão): o leitor só lê, não abre a porta. Desliga sozinho em 3 min.
- Cartão com histórico não é apagado, só desativado.
- Horários são gravados em horário de Brasília (UTC-3).

## Firmware

Abra `arduino/ControleChaves/ControleChaves.ino` na IDE do Arduino (biblioteca MFRC522) e envie para o Mega.
Ao ligar, ele grava o estado da tranca antes de configurar o pino (o relé não "clica" no boot), reinicia o RC522
após acionar o relé e, se a placa reiniciar com a tranca liberada, reabre por mais um ciclo.

## Estrutura

```
backend/src/serial/servico.js   regras (sessões, chaves, cartões)
backend/src/serial/protocolo.js leitura das linhas do Arduino
backend/src/routes/             API (auth, chaves, eventos, logs, rfid, status)
backend/src/db/                 schema.sql + migração (db.js)
frontend/                       painel (HTML/CSS/JS puro, sem dependências externas)
arduino/ControleChaves/         firmware
```
