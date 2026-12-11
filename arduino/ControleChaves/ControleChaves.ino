// =====================================================================================
// Claviculário - firmware principal (Arduino Mega 2560)  |  versão 3
//
// Funções: lê 16 sensores de chave, o sensor de porta e o leitor RFID RC522; envia tudo
// ao PC por texto na serial (9600 baud) e destrava a tranca quando o backend autoriza.
//
// Protocolo (uma linha por mensagem):
//   Arduino -> PC   BOOT                          placa (re)iniciou
//                   ESTADO,<16 bits>,<porta>      estado completo (boot, 1 s, 3 s, 10 s e a cada 30 s)
//                   CHAVE,<0..15>,<0|1>           chave mudou (1 = presente)
//                   PORTA,<0|1>                   porta mudou (1 = aberta)
//                   RFID,<UID em hexadecimal>     cartão lido
//   PC -> Arduino   "1" = abrir a tranca, "0" = negar
//
// Nenhum delay() bloqueante no laço principal: a tranca é temporizada por millis().
// =====================================================================================
#include <SPI.h>
#include <MFRC522.h>
#include <EEPROM.h>

// ---------------------------- MAPA DE PINOS ----------------------------
// Chaves 1..16 (posição 0..15). Atenção: as posições 10 e 11 (chaves 11 e 12) estão
// com os pinos trocados (33 e 32) de propósito, conforme a ligação real.
const uint8_t PINO_CHAVE[16] = {22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 33, 32, 34, 35, 36, 37};
#define PINO_PORTA   46   // sensor magnético da porta (reed) para GND
#define PINO_TRANCA  48   // módulo relé da tranca elétrica (ativo em LOW)
#define RST_PIN      49   // RC522 RST
#define SS_PIN       53   // RC522 SDA/SS   (MISO 50, MOSI 51, SCK 52 são o SPI do Mega)

// ---------------------------- AJUSTES ----------------------------
#define PORTA_FECHADA        LOW    // ímã perto do reed = contato fechado = LOW (pull-up interno)
#define CHAVE_PRESENTE_NIVEL LOW   // nível lido quando a chave está no lugar (valor do circuito atual)
#define RELE_LIGADO          LOW    // o relé liga em LOW
#define RELE_DESLIGADO       HIGH

const unsigned long DEBOUNCE_MS          = 250;
const unsigned long TEMPO_TRANCA_MS      = 7500;   // tempo com a tranca liberada
const unsigned long INTERVALO_ESTADO_MS  = 30000;
const unsigned long ESPERA_RESPOSTA_MS   = 3000;   // quanto esperar a resposta do PC após ler o cartão
const unsigned long REPETIR_CARTAO_MS    = 1500;   // ignora o mesmo cartão por esse tempo
const unsigned long CHECAR_RFID_MS       = 10000;  // verifica se o RC522 continua respondendo
const unsigned long REINICIO_RFID_APOS_MS = 150;   // reinicia o RC522 logo após acionar/soltar o relé

const int EEPROM_ENDERECO_FLAG = 0;
const uint8_t FLAG_ABRINDO = 0xA5;   // gravado enquanto a tranca está liberada (ver reabertura no setup)

MFRC522 rfid(SS_PIN, RST_PIN);

// ---------------------------- ESTADO ----------------------------
bool chavePresente[16];           // estado já filtrado (debounce)
bool chaveLida[16];               // última leitura bruta
unsigned long chaveDesde[16];     // quando a leitura bruta passou a ser essa

bool portaAberta;
bool portaLida;
unsigned long portaDesde;

bool trancaLiberada = false;
unsigned long trancaInicio = 0;
bool reiniciarRfid = false;
unsigned long reiniciarRfidEm = 0;

bool aguardandoResposta = false;
unsigned long respostaDesde = 0;

char ultimoUid[21] = "";
unsigned long ultimoUidMs = 0;

unsigned long ultimoEstadoMs = 0;
unsigned long bootMs = 0;
uint8_t estadosRapidosEnviados = 0;           // 0..3 (1 s, 3 s, 10 s após o boot)
const unsigned long ATRASOS_ESTADO[3] = {1000, 3000, 10000};

unsigned long ultimaChecagemRfid = 0;

// ---------------------------- UTILIDADES ----------------------------
bool lerChaveBruta(uint8_t i) { return digitalRead(PINO_CHAVE[i]) == CHAVE_PRESENTE_NIVEL; }
bool lerPortaBruta()          { return digitalRead(PINO_PORTA) != PORTA_FECHADA; }   // true = aberta

void enviarEstado() {
  char linha[32];
  uint8_t n = 0;
  memcpy(linha, "ESTADO,", 7); n = 7;
  for (uint8_t i = 0; i < 16; i++) linha[n++] = chavePresente[i] ? '1' : '0';
  linha[n++] = ',';
  linha[n++] = portaAberta ? '1' : '0';
  linha[n] = '\0';
  Serial.println(linha);
  ultimoEstadoMs = millis();
}

// Reinicia o RC522: o relé gera ruído e já travou o leitor nos testes.
void reiniciarLeitorRfid() {
  digitalWrite(RST_PIN, LOW);
  delay(10);
  digitalWrite(RST_PIN, HIGH);
  delay(10);
  rfid.PCD_Init();
}

// ---------------------------- TRANCA ----------------------------
void abrirTranca() {
  if (trancaLiberada) {            // já aberta: só renova o tempo
    trancaInicio = millis();
    return;
  }
  EEPROM.update(EEPROM_ENDERECO_FLAG, FLAG_ABRINDO);   // se a placa reiniciar agora, reabre no boot
  digitalWrite(PINO_TRANCA, RELE_LIGADO);
  trancaLiberada = true;
  trancaInicio = millis();
}

void atualizarTranca() {
  if (trancaLiberada && millis() - trancaInicio >= TEMPO_TRANCA_MS) {
    EEPROM.update(EEPROM_ENDERECO_FLAG, 0);            // limpa ANTES de soltar o relé
    digitalWrite(PINO_TRANCA, RELE_DESLIGADO);
    trancaLiberada = false;
    reiniciarRfid = true;                              // o pico do relé pode derrubar o RC522
    reiniciarRfidEm = millis() + REINICIO_RFID_APOS_MS;
  }
  if (reiniciarRfid && (long)(millis() - reiniciarRfidEm) >= 0) {
    reiniciarLeitorRfid();
    reiniciarRfid = false;
  }
}

// ---------------------------- SENSORES ----------------------------
void lerChaves() {
  unsigned long agora = millis();
  for (uint8_t i = 0; i < 16; i++) {
    bool lida = lerChaveBruta(i);
    if (lida != chaveLida[i]) { chaveLida[i] = lida; chaveDesde[i] = agora; }
    if (lida != chavePresente[i] && agora - chaveDesde[i] >= DEBOUNCE_MS) {
      chavePresente[i] = lida;
      Serial.print(F("CHAVE,")); Serial.print(i); Serial.print(','); Serial.println(lida ? 1 : 0);
    }
  }
}

void lerPorta() {
  unsigned long agora = millis();
  bool lida = lerPortaBruta();
  if (lida != portaLida) { portaLida = lida; portaDesde = agora; }
  if (lida != portaAberta && agora - portaDesde >= DEBOUNCE_MS) {
    portaAberta = lida;
    Serial.print(F("PORTA,")); Serial.println(lida ? 1 : 0);
  }
}

// ---------------------------- RFID ----------------------------
void lerCartao() {
  if (!rfid.PICC_IsNewCardPresent()) return;
  if (!rfid.PICC_ReadCardSerial()) return;

  char uid[21];
  uint8_t n = 0;
  for (uint8_t i = 0; i < rfid.uid.size && n < 20; i++) {
    const char* hex = "0123456789ABCDEF";
    uid[n++] = hex[rfid.uid.uidByte[i] >> 4];
    uid[n++] = hex[rfid.uid.uidByte[i] & 0x0F];
  }
  uid[n] = '\0';
  rfid.PICC_HaltA();
  rfid.PCD_StopCrypto1();

  unsigned long agora = millis();
  if (strcmp(uid, ultimoUid) == 0 && agora - ultimoUidMs < REPETIR_CARTAO_MS) return;
  strcpy(ultimoUid, uid);
  ultimoUidMs = agora;

  Serial.print(F("RFID,")); Serial.println(uid);
  aguardandoResposta = true;
  respostaDesde = agora;
}

// Resposta do PC: '1' abre, '0' nega. Qualquer outro caractere é ignorado.
void lerRespostaPc() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '1' && aguardandoResposta) { abrirTranca(); aguardandoResposta = false; }
    else if (c == '0') aguardandoResposta = false;
  }
  if (aguardandoResposta && millis() - respostaDesde > ESPERA_RESPOSTA_MS) aguardandoResposta = false;
}

// Se o RC522 parar de responder (versão 0x00/0xFF), reinicia.
void vigiarRfid() {
  if (millis() - ultimaChecagemRfid < CHECAR_RFID_MS) return;
  ultimaChecagemRfid = millis();
  byte v = rfid.PCD_ReadRegister(MFRC522::VersionReg);
  if (v == 0x00 || v == 0xFF) reiniciarLeitorRfid();
}

// ---------------------------- ESTADO PERIÓDICO ----------------------------
void enviarEstadoSeNecessario() {
  unsigned long agora = millis();
  if (estadosRapidosEnviados < 3 && agora - bootMs >= ATRASOS_ESTADO[estadosRapidosEnviados]) {
    estadosRapidosEnviados++;
    enviarEstado();
    return;
  }
  if (agora - ultimoEstadoMs >= INTERVALO_ESTADO_MS) enviarEstado();
}

// ---------------------------- SETUP / LOOP ----------------------------
void setup() {
  // 1) Tranca: grava HIGH (desligado) ANTES de virar saída, para o relé não clicar no boot.
  digitalWrite(PINO_TRANCA, RELE_DESLIGADO);
  pinMode(PINO_TRANCA, OUTPUT);

  // 2) Sensores com pull-up interno (o Mega não tem pull-down).
  for (uint8_t i = 0; i < 16; i++) pinMode(PINO_CHAVE[i], INPUT_PULLUP);
  pinMode(PINO_PORTA, INPUT_PULLUP);

  Serial.begin(9600);

  // 3) RC522: SS em HIGH antes de iniciar o SPI e RST como saída (reset por hardware).
  pinMode(SS_PIN, OUTPUT);
  digitalWrite(SS_PIN, HIGH);
  pinMode(RST_PIN, OUTPUT);
  digitalWrite(RST_PIN, HIGH);
  SPI.begin();
  reiniciarLeitorRfid();

  // 4) Estado inicial sem gerar CHAVE/PORTA: o ESTADO leva tudo ao PC.
  delay(50);
  unsigned long agora = millis();
  for (uint8_t i = 0; i < 16; i++) {
    chavePresente[i] = chaveLida[i] = lerChaveBruta(i);
    chaveDesde[i] = agora;
  }
  portaAberta = portaLida = lerPortaBruta();
  portaDesde = agora;

  bootMs = agora;
  ultimaChecagemRfid = agora;

  Serial.println(F("BOOT"));
  enviarEstado();

  // 5) Se a placa reiniciou com a tranca liberada (ex.: pico do relé), reabre por mais um ciclo.
  if (EEPROM.read(EEPROM_ENDERECO_FLAG) == FLAG_ABRINDO) abrirTranca();
}

void loop() {
  lerChaves();
  lerPorta();
  lerRespostaPc();
  atualizarTranca();
  if (!trancaLiberada) lerCartao();   // com o relé ligado o RC522 fica mais sujeito a ruído
  vigiarRfid();
  enviarEstadoSeNecessario();
}
