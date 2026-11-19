// station.ino: plant station firmware for the Seeed XIAO nRF52840
// (Arduino IDE board package "Seeed nRF52 Boards", board "Seeed XIAO nRF52840").
//
// Milestone version: every 5 s it reads the soil sensor, applies the automatic rule
// (LED on when the soil is drier than SOIL_MIN), and sends the reading to the gateway
// over BLE as JSON. Phase 2 adds the water-level sensor, the pump and commands.
#include <bluefruit.h>
#include "config.h"

BLEService        irrigation(SERVICE_UUID);
BLECharacteristic telemetry(TELEMETRY_UUID);   // station → gateway (notify)
BLECharacteristic command(COMMAND_UUID);       // gateway → station (write)

int soil = 0;              // last soil reading, 0–100 %
int rawSoil = 0;           // last raw ADC value, for calibration
bool ledState = false;        // output state that gets reported
unsigned long lastReport = 0;

// Reads the soil sensor and converts it to %. Capacitive sensors read HIGHER when drier,
// so SOIL_DRY maps to 0 % and SOIL_WET to 100 %.
int readSoilPercent() {
  rawSoil = analogRead(SOIL_PIN);
  return constrain(map(rawSoil, SOIL_DRY, SOIL_WET, 0, 100), 0, 100);
}

// Called by Bluefruit when the gateway writes a command. The milestone only logs it;
// Phase 2 parses the JSON and changes the mode or the pump.
void onCommand(uint16_t conn, BLECharacteristic* chr, uint8_t* data, uint16_t len) {
  Serial.print("command received: ");
  Serial.write(data, len);
  Serial.println();
}

void onConnect(uint16_t conn) {
  Serial.println("gateway connected");
}

void onDisconnect(uint16_t conn, uint8_t reason) {
  Serial.print("gateway disconnected, reason 0x");
  Serial.println(reason, HEX);   // advertising restarts on its own
}

// Sets up the BLE service and starts advertising as DEVICE_ID
void setupBle() {
  Bluefruit.configPrphBandwidth(BANDWIDTH_MAX);   // allows a 247-byte MTU; must come before begin()
  Bluefruit.begin();
  Bluefruit.setName(DEVICE_ID);
  Bluefruit.Periph.setConnectCallback(onConnect);
  Bluefruit.Periph.setDisconnectCallback(onDisconnect);

  irrigation.begin();

  telemetry.setProperties(CHR_PROPS_READ | CHR_PROPS_NOTIFY);
  telemetry.setPermission(SECMODE_OPEN, SECMODE_NO_ACCESS);
  telemetry.setMaxLen(200);
  telemetry.begin();

  command.setProperties(CHR_PROPS_WRITE | CHR_PROPS_WRITE_WO_RESP);
  command.setPermission(SECMODE_NO_ACCESS, SECMODE_OPEN);
  command.setMaxLen(200);
  command.setWriteCallback(onCommand);
  command.begin();

  Bluefruit.Advertising.addFlags(BLE_GAP_ADV_FLAGS_LE_ONLY_GENERAL_DISC_MODE);
  Bluefruit.Advertising.addService(irrigation);   // the gateway finds stations by this UUID
  Bluefruit.ScanResponse.addName();               // the name doesn't fit next to a 128-bit UUID
  Bluefruit.Advertising.restartOnDisconnect(true);
  Bluefruit.Advertising.start(0);                 // advertise forever
}

// Sends one JSON reading to the gateway and prints it for the Serial Monitor.
// Format: docs/interfaces.md ("led" is the milestone's output; Phase 2 adds water and pump).
void sendTelemetry() {
  char buf[160];
  int n = snprintf(buf, sizeof buf,
                   "{\"id\":\"%s\",\"soil\":%d,\"mode\":\"auto\",\"pump\":0,\"led\":%d,\"soilMin\":%d}",
                   DEVICE_ID, soil, ledState ? 1 : 0, SOIL_MIN);

  Serial.print("raw=");
  Serial.print(rawSoil);
  Serial.print("  ");
  Serial.println(buf);

  if (Bluefruit.connected()) {
    telemetry.notify(buf, n);
  }
}

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);   // 0–4095
  pinMode(LED_PIN, OUTPUT);
  setupBle();
  Serial.println(DEVICE_ID " started, advertising over BLE");
}

void loop() {
  if (millis() - lastReport >= REPORT_MS) {
    lastReport = millis();
    soil = readSoilPercent();
    ledState = soil < SOIL_MIN;                     // automatic rule: dry soil → LED on
    digitalWrite(LED_PIN, ledState ? HIGH : LOW);
    sendTelemetry();
  }
}
