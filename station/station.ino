// station.ino: room node firmware for the two-room smart ventilation system (final project).
// Both rooms run this same sketch; only DEVICE_ID in config.h differs (PLANT-01 / PLANT-02).
//
// Board: nice!nano v2 built as "Adafruit Feather nRF52840 Express" (Adafruit nRF52 core, Bluefruit).
//
// What it does (loop() never blocks: no delay(), only millis() timers):
//   1. handles a command the gateway wrote over BLE (saved by the BLE callback, acted on in loop())
//   2. every 5 s reads the DHT11 (temperature + humidity), applies the AUTO rule and sends a reading
//   3. sends a reading right away after any change (fan, mode, settings), so the website can confirm
//      a command from the state the node itself reports
//
// AUTO rule (thresholds in config.h, changeable by command):
//   fan ON when temp >= tempMax OR hum >= humMax; OFF when temp <= tempMax − TEMP_HYST AND
//   hum <= humMax − HUM_HYST; in between it keeps its state. No good reading → fan off (safe).
// MANUAL: the fan stays as the last command set it; readings are still reported.
//
// Commands (docs/interfaces.md), JSON written to the command characteristic:
//   {"cmd":"mode","mode":"auto"}   back to the sensor rule (re-evaluated immediately)
//   {"cmd":"mode","mode":"manual"} manual; the fan keeps its current state
//   {"cmd":"fan","on":true}        fan on and MANUAL (no timer: stays on until told otherwise)
//   {"cmd":"fan","on":false}       fan off and MANUAL
//   {"cmd":"settings","tempMax":26,"humMax":60}   either or both; tempMax 0–50 °C, humMax 0–100 %
// A command with a missing or out-of-range field is ignored as a whole and the reason is printed
// on the Serial Monitor.
#include <bluefruit.h>
#include <ArduinoJson.h>
#include <DHT.h>
#include <string.h>
#include "config.h"

// ---------------------------------------------------------------- BLE objects

BLEService        ventilation(SERVICE_UUID);
BLECharacteristic telemetry(TELEMETRY_UUID);   // node → gateway (notify + read)
BLECharacteristic command(COMMAND_UUID);       // gateway → node (write)

const uint16_t TELEMETRY_MAX_LEN = 200;        // fits the 247-byte MTU (244-byte payload) with room to spare
const uint16_t COMMAND_MAX_LEN   = 200;

// ---------------------------------------------------------------- state

enum Mode { MODE_AUTO, MODE_MANUAL };
Mode mode = MODE_AUTO;
bool fanOn = false;              // reported as "fan"

DHT dht(DHT_PIN, DHT_TYPE);
float temp = 0, hum = 0;         // latest reading (°C, %)
bool readingOk = false;          // false until the first good read, and after a failed read
float tempMax = TEMP_MAX_DEFAULT;
float humMax  = HUM_MAX_DEFAULT;

bool reportNow = false;          // set by any change; loop() sends a reading as soon as it may
unsigned long lastReportMs = 0;
unsigned long lastSampleMs = 0;

// Command hand-off from the BLE callback to loop(). The Bluefruit callback runs in the BLE task,
// so it only copies the bytes here and raises the flag; loop() parses and acts on them.
// (The gateway does the same with its BLE → MQTT queue.)
char cmdBuf[COMMAND_MAX_LEN + 1];
volatile bool cmdPending = false;

// ---------------------------------------------------------------- device control

void autoControl();               // defined below; setMode() and applySettings() use it

// Switches the fan output (an LED standing in for the fan, or a PN2222 fan driver on the same
// pin) and remembers its state. Every change triggers an immediate report.
void setFan(bool on) {
  digitalWrite(FAN_PIN, on ? HIGH : LOW);
  if (on != fanOn) {
    fanOn = on;
    reportNow = true;
    Serial.println(on ? "fan ON" : "fan OFF");
  }
}

// Changes the mode, lights the mode LED in manual, and reports. Going to manual leaves the fan
// as it is (manual holds the last state); going to auto re-applies the sensor rule right away.
void setMode(Mode m) {
  if (m != mode) Serial.println(m == MODE_AUTO ? "mode → auto" : "mode → manual");
  mode = m;
  digitalWrite(MODE_LED_PIN, m == MODE_MANUAL ? HIGH : LOW);
  reportNow = true;
  if (m == MODE_AUTO) autoControl();
}

// ---------------------------------------------------------------- sensor

// True if f is NaN or infinite. The nRF52 cores compile with -ffast-math, which lets the
// compiler assume NaN never happens, so isnan() is always false; checking the bits works.
bool isBadFloat(float f) {
  uint32_t bits;
  memcpy(&bits, &f, sizeof bits);
  return (bits & 0x7F800000UL) == 0x7F800000UL;   // exponent all ones = NaN or ±infinity
}

// Reads the DHT11 (about 25 ms, fine for loop()). The reading counts only if it is real: not NaN,
// not the all-zero result of a failed read, and inside the sensor's physical range.
void readDht() {
  float t = dht.readTemperature(false, true);   // force a fresh read of the sensor
  float h = dht.readHumidity();                 // same read (the library caches it for 2 s)
  if (isBadFloat(t) || isBadFloat(h) || (t == 0.0f && h == 0.0f) ||
      t < -40.0f || t > 80.0f || h < 0.0f || h > 100.0f) {
    readingOk = false;
    Serial.println("DHT read failed (check VCC on pin 25 and the data wire on pin 12)");
    return;
  }
  temp = t;
  hum = h;
  readingOk = true;
}

// ---------------------------------------------------------------- automatic control

// AUTO rule with hysteresis. ON if either value reached its threshold; OFF only when both are
// clearly below (threshold minus hysteresis); otherwise keep the current state. Without a good
// reading the fan goes off (fail safe: never act on missing data). Does nothing in MANUAL.
void autoControl() {
  if (mode != MODE_AUTO) return;
  if (!readingOk) {
    setFan(false);
    return;
  }
  bool tooWarm  = temp >= tempMax || hum >= humMax;
  bool coolDown = temp <= tempMax - TEMP_HYST && hum <= humMax - HUM_HYST;
  if (tooWarm) setFan(true);
  else if (coolDown) setFan(false);
  // between the bands: unchanged
}

// ---------------------------------------------------------------- commands

// Called by Bluefruit (BLE task) when the gateway writes the command characteristic.
// Only copies the JSON into cmdBuf and raises cmdPending; serviceCommand() in loop() acts on it.
// If loop() hasn't taken the previous command yet, the new one is dropped (and logged).
void onCommand(uint16_t conn, BLECharacteristic* chr, uint8_t* data, uint16_t len) {
  (void)conn; (void)chr;
  if (cmdPending) {
    Serial.println("command dropped: previous one not handled yet");
    return;
  }
  if (len > COMMAND_MAX_LEN) {
    Serial.println("command dropped: too long");
    return;
  }
  memcpy(cmdBuf, data, len);
  cmdBuf[len] = '\0';
  __sync_synchronize();              // the bytes are in place before loop() can see the flag
  cmdPending = true;
}

// {"cmd":"settings","tempMax":X,"humMax":Y}: either or both; tempMax 0–50 °C, humMax 0–100 %.
// If any given field is invalid, nothing changes. Returns false if the command was invalid.
bool applySettings(JsonDocument& doc) {
  JsonVariant vT = doc["tempMax"], vH = doc["humMax"];
  if (vT.isNull() && vH.isNull()) {
    Serial.println("command ignored: settings needs tempMax and/or humMax");
    return false;
  }
  if (!vT.isNull() && (!vT.is<float>() || vT.as<float>() < 0.0f || vT.as<float>() > 50.0f)) {
    Serial.println("command ignored: tempMax must be a number from 0 to 50");
    return false;
  }
  if (!vH.isNull() && (!vH.is<float>() || vH.as<float>() < 0.0f || vH.as<float>() > 100.0f)) {
    Serial.println("command ignored: humMax must be a number from 0 to 100");
    return false;
  }
  if (!vT.isNull()) tempMax = vT.as<float>();
  if (!vH.isNull()) humMax = vH.as<float>();
  Serial.print("settings → tempMax ");   // print(float, 1): the cores' printf may lack %f
  Serial.print(tempMax, 1);
  Serial.print(" °C, humMax ");
  Serial.println(humMax, 1);
  autoControl();                         // new thresholds take effect at once in AUTO
  return true;
}

// Parses one command JSON and applies it if every field is valid. Any accepted command makes the
// node report right away, so the website sees the state the node itself reports.
void handleCommand(const char* json) {
  Serial.print("command received: ");
  Serial.println(json);

  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, json);
  if (err) {
    Serial.print("command ignored: not valid JSON: ");
    Serial.println(err.c_str());
    return;
  }
  const char* cmd = doc["cmd"] | "";

  if (strcmp(cmd, "mode") == 0) {
    const char* m = doc["mode"] | "";
    if (strcmp(m, "auto") == 0) setMode(MODE_AUTO);
    else if (strcmp(m, "manual") == 0) setMode(MODE_MANUAL);
    else {
      Serial.println("command ignored: mode must be \"auto\" or \"manual\"");
      return;
    }
  } else if (strcmp(cmd, "fan") == 0) {
    if (!doc["on"].is<bool>()) {
      Serial.println("command ignored: fan needs \"on\": true or false");
      return;
    }
    setMode(MODE_MANUAL);            // a fan command takes over from the sensor until "auto"
    setFan(doc["on"].as<bool>());
  } else if (strcmp(cmd, "settings") == 0) {
    if (!applySettings(doc)) return;
  } else {
    Serial.println("command ignored: cmd must be \"mode\", \"fan\" or \"settings\"");
    return;
  }
  reportNow = true;                  // confirm even if nothing changed (e.g. fan off while off)
}

// Takes the command the BLE callback saved (if any) and handles it in loop() context
void serviceCommand() {
  if (!cmdPending) return;
  char json[COMMAND_MAX_LEN + 1];
  strcpy(json, cmdBuf);              // copy first, then free the buffer for the next write
  cmdPending = false;
  handleCommand(json);
}

// ---------------------------------------------------------------- telemetry

// Rounds to one decimal as a double, so ArduinoJson prints 23.4 rather than 23.39999962
double round1(float x) {
  return (double)lroundf(x * 10.0f) / 10.0;
}

// Builds one JSON reading, notifies the gateway and prints it. Format (docs/interfaces.md):
//   {"id","temp","hum","mode","fan","tempMax","humMax"}   temp/hum are null after a failed read.
void sendTelemetry() {
  JsonDocument doc;
  doc["id"] = DEVICE_ID;
  if (readingOk) {
    doc["temp"] = round1(temp);
    doc["hum"] = round1(hum);
  } else {
    doc["temp"] = nullptr;           // no made-up values: the dashboard shows "no reading"
    doc["hum"] = nullptr;
  }
  doc["mode"] = mode == MODE_AUTO ? "auto" : "manual";
  doc["fan"] = fanOn ? 1 : 0;
  doc["tempMax"] = round1(tempMax);
  doc["humMax"] = round1(humMax);

  char buf[TELEMETRY_MAX_LEN + 1];
  size_t n = serializeJson(doc, buf, sizeof buf);
  if (n == 0 || n >= TELEMETRY_MAX_LEN) {
    Serial.println("telemetry too long, not sent");
    return;
  }
  Serial.println(buf);
  lastReportMs = millis();
  reportNow = false;

  if (Bluefruit.connected()) telemetry.notify(buf, n);   // also updates the readable value
  else telemetry.write(buf, n);                          // keep the read value fresh for nRF Connect
}

// Every SAMPLE_MS: read the sensor, apply the AUTO rule, send the reading (the 5 s report)
void sampleIfDue() {
  if (millis() - lastSampleMs < SAMPLE_MS) return;
  lastSampleMs = millis();
  readDht();
  autoControl();
  sendTelemetry();
}

// Sends a reading right away after a change, at most every MIN_GAP_MS
void reportIfChanged() {
  if (reportNow && millis() - lastReportMs >= MIN_GAP_MS) sendTelemetry();
}

// ---------------------------------------------------------------- BLE setup

// Logs the gateway connecting (one connection at a time) and gives it a reading straight away
void onConnect(uint16_t conn) {
  (void)conn;
  Serial.println("gateway connected");
  reportNow = true;
}

// Logs the disconnect; advertising restarts on its own (restartOnDisconnect below)
void onDisconnect(uint16_t conn, uint8_t reason) {
  (void)conn;
  Serial.print("gateway disconnected, reason 0x");
  Serial.println(reason, HEX);
}

// Sets up the service (telemetry notify+read, command write) and advertises as DEVICE_ID.
// The gateway finds nodes by the service UUID and a name starting "PLANT-".
void setupBle() {
  Bluefruit.configPrphBandwidth(BANDWIDTH_MAX);   // allows a 247-byte MTU; must come before begin()
  Bluefruit.begin();
  Bluefruit.setName(DEVICE_ID);
  Bluefruit.Periph.setConnectCallback(onConnect);
  Bluefruit.Periph.setDisconnectCallback(onDisconnect);

  ventilation.begin();

  telemetry.setProperties(CHR_PROPS_READ | CHR_PROPS_NOTIFY);
  telemetry.setPermission(SECMODE_OPEN, SECMODE_NO_ACCESS);
  telemetry.setMaxLen(TELEMETRY_MAX_LEN);
  telemetry.begin();

  command.setProperties(CHR_PROPS_WRITE | CHR_PROPS_WRITE_WO_RESP);
  command.setPermission(SECMODE_NO_ACCESS, SECMODE_OPEN);
  command.setMaxLen(COMMAND_MAX_LEN);
  command.setWriteCallback(onCommand);
  command.begin();

  Bluefruit.Advertising.addFlags(BLE_GAP_ADV_FLAGS_LE_ONLY_GENERAL_DISC_MODE);
  Bluefruit.Advertising.addService(ventilation);  // the gateway filters on this UUID
  Bluefruit.ScanResponse.addName();               // the name doesn't fit next to a 128-bit UUID
  Bluefruit.Advertising.restartOnDisconnect(true);// advertise again after the gateway drops
  Bluefruit.Advertising.start(0);                 // advertise forever
}

// ---------------------------------------------------------------- setup / loop

// Outputs off first (fan off, auto → mode LED off), sensor powered, then BLE
void setup() {
  Serial.begin(115200);

  pinMode(FAN_PIN, OUTPUT);
  digitalWrite(FAN_PIN, LOW);
  pinMode(MODE_LED_PIN, OUTPUT);
  digitalWrite(MODE_LED_PIN, LOW);

  if (VCC_EN_PIN >= 0) {             // nice!nano: switch on the VCC pad that powers the DHT11
    pinMode(VCC_EN_PIN, OUTPUT);
    digitalWrite(VCC_EN_PIN, VCC_ON_LEVEL);
  }
  dht.begin();
  lastSampleMs = millis();           // first read 5 s from now: the DHT needs ~1 s after power-up

  setupBle();
  Serial.println(DEVICE_ID " started, advertising over BLE");
}

// One non-blocking pass: command → 5 s sample/report → immediate report after a change
void loop() {
  serviceCommand();
  sampleIfDue();
  reportIfChanged();
}
