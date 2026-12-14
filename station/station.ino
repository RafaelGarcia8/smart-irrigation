// station.ino: plant station firmware v2 (final project). One sketch for both stations;
// station/config.h picks the station (PLANT-01 / PLANT-02), its kind, pins and calibration.
//
// Board: nice!nano v2 built as "Adafruit Feather nRF52840 Express" (Adafruit nRF52 core), or a
// Seeed XIAO nRF52840 ("Seeed nRF52 Boards"). Both use the Bluefruit BLE library.
//
// What it does, every pass of loop() (loop() never blocks: no delay(), only millis() timers):
//   1. handles a command the gateway wrote over BLE (saved by the BLE callback, acted on here)
//   2. reads its sensor on a timer (DHT11 every 2.5 s, or the soil probe every 1 s)
//   3. ends a timed output run when its time is up (never more than 15 s per run)
//   4. in auto mode, drives the output from the reading:
//        TEMP station: LED (and optional fan) on above tempMax, off below tempMax − 0.5 °C
//        SOIL station: Watching → Dosing (soil < soilMin: pump on for doseSec) → Soaking (2 min) → Watching
//   5. sends a full JSON reading over BLE notify every 5 s, and right away after any change
//      (output, mode, settings) so the website can confirm that a command took effect.
//
// Commands (docs/interfaces.md), JSON written to the command characteristic:
//   {"cmd":"mode","mode":"auto"}       sensor control again (auto logic restarts from Watching)
//   {"cmd":"mode","mode":"manual"}     manual: output off until a pump command
//   {"cmd":"pump","on":true,"sec":5}   output on for 1–15 s, then off; switches to MANUAL
//   {"cmd":"pump","on":false}          output off now; switches to MANUAL
//   {"cmd":"settings","tempMax":28}    TEMP station (0–60 °C)
//   {"cmd":"settings","soilMin":35,"doseSec":5}   SOIL station (0–100 %, 1–15 s)
// A command with a missing or out-of-range field is ignored as a whole and the reason is
// printed on the Serial Monitor. Settings for the other kind of station are ignored.
#include <bluefruit.h>
#include <ArduinoJson.h>
#include <string.h>
#include "config.h"
#if STATION_KIND == STATION_TEMP
#include <DHT.h>
#endif

// ---------------------------------------------------------------- BLE objects

BLEService        irrigation(SERVICE_UUID);
BLECharacteristic telemetry(TELEMETRY_UUID);   // station → gateway (notify + read)
BLECharacteristic command(COMMAND_UUID);       // gateway → station (write)

const uint16_t TELEMETRY_MAX_LEN = 200;        // fits the 247-byte MTU (244-byte payload) with room to spare
const uint16_t COMMAND_MAX_LEN   = 200;

// ---------------------------------------------------------------- state shared by both kinds

enum Mode { MODE_AUTO, MODE_MANUAL };
Mode mode = MODE_AUTO;

bool outputOn = false;           // TEMP: LED (+ fan); SOIL: pump motor (+ blue LED). Reported as "pump"
bool timedRun = false;           // true while the output runs for a fixed time (pump command / dose)
unsigned long runStartMs = 0;    // when the timed run (or, on SOIL, any pump run) started
unsigned long runLengthMs = 0;   // how long the timed run lasts (always ≤ MAX_RUN_MS)

bool reportNow = false;          // set by any change; loop() sends a reading as soon as it can
unsigned long lastReportMs = 0;
unsigned long lastSenseMs = 0;

// Command hand-off from the BLE callback to loop(). The Bluefruit callback runs in the BLE
// task, so it only copies the bytes here and raises the flag; loop() parses and acts on them.
// (The gateway does the same with its BLE → MQTT queue.)
char cmdBuf[COMMAND_MAX_LEN + 1];
volatile bool cmdPending = false;

// ---------------------------------------------------------------- per-kind state

#if STATION_KIND == STATION_TEMP
DHT dht(DHT_PIN, DHT_TYPE);
float temp = 0, hum = 0;         // last GOOD reading (°C, %)
unsigned long lastGoodMs = 0;    // when it was taken; 0 = never
float tempMax = TEMP_MAX_DEFAULT;
#else
static_assert(SOIL_DRY_RAW != SOIL_WET_RAW, "SOIL_DRY_RAW and SOIL_WET_RAW must differ (config.h)");
enum SoilState { WATCHING, DOSING, SOAKING };
SoilState soilState = WATCHING;
unsigned long soakStartMs = 0;
int soil = 0;                    // last soil reading, 0–100 %
int rawSoil = 0;                 // last raw ADC value, printed for calibration
bool haveSoil = false;           // false until the first read (no auto decision on no data)
bool dryLed = false;             // red LED: soil below soilMin
int soilMin = SOIL_MIN_DEFAULT;
int doseSec = DOSE_SEC_DEFAULT;
#endif

// ---------------------------------------------------------------- device control

// Drives the physical output and remembers its state. Every change triggers an immediate report.
// TEMP: the LED (and the fan driver if FAN_PIN is set). SOIL: the PN2222 that switches the
// motor ("pump") from the 5 V rail, plus the blue "pump running" LED.
void setOutput(bool on) {
#if STATION_KIND == STATION_TEMP
  digitalWrite(LED_PIN, on ? HIGH : LOW);
  if (FAN_PIN >= 0) digitalWrite(FAN_PIN, on ? HIGH : LOW);
#else
  digitalWrite(PUMP_PIN, on ? HIGH : LOW);
  digitalWrite(BLUE_LED_PIN, on ? HIGH : LOW);
#endif
  if (on != outputOn) {
    if (on) runStartMs = millis();   // the 15 s safety limit counts from here
    outputOn = on;
    reportNow = true;
    Serial.println(on ? "output ON" : "output OFF");
  }
}

// Turns the output on for `sec` seconds; updateTimedRun() turns it off again.
// The length is clamped to 1 s … MAX_RUN_MS (15 s) whatever the caller asks for.
void startTimedRun(int sec) {
  unsigned long ms = (unsigned long)constrain(sec, 1, 15) * 1000UL;
  if (ms > MAX_RUN_MS) ms = MAX_RUN_MS;
  runLengthMs = ms;
  timedRun = true;
  setOutput(true);
  runStartMs = millis();             // restart the clock even if the output was already on
}

// Turns the output off and cancels any timed run.
void stopOutput() {
  timedRun = false;
  setOutput(false);
}

// Ends a timed run when its time is up. On a SOIL station it also enforces the hard 15 s
// limit on ANY pump run, so the motor can never be left on by a logic mistake.
void updateTimedRun() {
  if (!outputOn) return;
  unsigned long ranMs = millis() - runStartMs;
  if (timedRun && ranMs >= runLengthMs) {
    Serial.println("timed run finished");
    stopOutput();
  }
#if STATION_KIND == STATION_SOIL
  if (outputOn && ranMs >= MAX_RUN_MS) {
    Serial.println("SAFETY: pump ran 15 s, forced off");
    stopOutput();
  }
#endif
}

// Changes the mode and reports it. Switching mode always turns the output off first:
// to manual → nothing runs until a pump command; to auto → the sensor logic starts fresh.
void setMode(Mode m) {
  stopOutput();
#if STATION_KIND == STATION_SOIL
  soilState = WATCHING;              // auto restarts from Watching (a dry reading doses right away)
#endif
  if (m != mode) Serial.println(m == MODE_AUTO ? "mode → auto" : "mode → manual");
  mode = m;
  reportNow = true;
}

// ---------------------------------------------------------------- sensors

#if STATION_KIND == STATION_TEMP
// True if f is NaN or infinite. The nRF52 cores compile with -ffast-math, which lets the
// compiler assume NaN never happens, so isnan() is always false; checking the bits works.
bool isBadFloat(float f) {
  uint32_t bits;
  memcpy(&bits, &f, sizeof bits);
  return (bits & 0x7F800000UL) == 0x7F800000UL;   // exponent all ones = NaN or ±infinity
}

// Reads the DHT11 (about 25 ms). Keeps the reading only if it is real: not NaN, not the
// all-zero result of a failed read, and inside the sensor's physical range.
void readDht() {
  float t = dht.readTemperature(false, true);   // force a fresh read of the sensor
  float h = dht.readHumidity();                 // same read (the library caches it for 2 s)
  if (isBadFloat(t) || isBadFloat(h) || (t == 0.0f && h == 0.0f) ||
      t < -40.0f || t > 80.0f || h < 0.0f || h > 100.0f) {
    Serial.println("DHT read failed (check VCC on pin 25 and the data wire on pin 12)");
    return;
  }
  temp = t;
  hum = h;
  lastGoodMs = millis();
}

// True while the last good DHT reading is recent enough to report and to act on
bool tempValid() {
  return lastGoodMs != 0 && millis() - lastGoodMs < STALE_MS;
}
#else
// Reads the soil probe (average of 8 samples to smooth noise) and converts it to %:
// SOIL_DRY_RAW → 0 %, SOIL_WET_RAW → 100 % (works whichever way the probe goes).
void readSoil() {
  long sum = 0;
  for (int i = 0; i < 8; i++) sum += analogRead(SOIL_PIN);   // ~8 × 40 µs, doesn't block BLE
  rawSoil = sum / 8;
  soil = constrain(map(rawSoil, SOIL_DRY_RAW, SOIL_WET_RAW, 0, 100), 0, 100);
  haveSoil = true;
}
#endif

// Reads the sensor when its period is up
void senseIfDue() {
#if STATION_KIND == STATION_TEMP
  const unsigned long period = SENSE_MS_TEMP;
#else
  const unsigned long period = SENSE_MS_SOIL;
#endif
  if (millis() - lastSenseMs < period) return;
  lastSenseMs = millis();
#if STATION_KIND == STATION_TEMP
  readDht();
#else
  readSoil();
#endif
}

// ---------------------------------------------------------------- automatic control

#if STATION_KIND == STATION_TEMP
// Auto rule for the temperature station: output on when temp > tempMax, off when temp drops
// below tempMax − TEMP_HYSTERESIS; in between it keeps its state. No recent good reading
// → output off (fail safe: never act on missing data).
void autoControl() {
  if (mode != MODE_AUTO) return;     // manual: the output stays as the last command left it
  if (!tempValid()) {
    if (outputOn) stopOutput();
    return;
  }
  if (!outputOn && temp > tempMax) setOutput(true);
  else if (outputOn && temp < tempMax - TEMP_HYSTERESIS) setOutput(false);
}
#else
// The red LED shows "soil dry" (below soilMin) in both modes. There is no water-level sensor on
// this station (the kit's only analog probe is used as the soil probe), so the design's
// "water ≤ 10 % → pump off, red LED" rule and the "water" field are left out.
void updateDryLed() {
  bool dry = haveSoil && soil < soilMin;
  digitalWrite(RED_LED_PIN, dry ? HIGH : LOW);
  if (dry != dryLed) {
    dryLed = dry;
    reportNow = true;
  }
}

// Auto state machine for the soil station:
//   Watching: pump off; when soil < soilMin → Dosing
//   Dosing:   pump runs doseSec (timed run); when it stops → Soaking
//   Soaking:  pump off for SOAK_MS (2 min) so the water reaches the probe → Watching
void autoControl() {
  updateDryLed();
  if (mode != MODE_AUTO || !haveSoil) return;
  switch (soilState) {
    case WATCHING:
      if (soil < soilMin) {
        Serial.printf("soil %d %% < soilMin %d %%: dosing %d s\n", soil, soilMin, doseSec);
        startTimedRun(doseSec);
        soilState = DOSING;
      }
      break;
    case DOSING:
      if (!outputOn) {               // updateTimedRun() ended the dose
        Serial.println("dose done, soaking 2 min");
        soakStartMs = millis();
        soilState = SOAKING;
      }
      break;
    case SOAKING:
      if (millis() - soakStartMs >= SOAK_MS) {
        Serial.println("soak done, watching");
        soilState = WATCHING;
      }
      break;
  }
}
#endif

// ---------------------------------------------------------------- commands

// Called by Bluefruit (BLE task) when the gateway writes the command characteristic.
// Only copies the JSON into cmdBuf and raises cmdPending; handleCommand() in loop() acts on it.
// If loop() hasn't taken the previous command yet, the new one is dropped (and logged).
void onCommand(uint16_t conn, BLECharacteristic* chr, uint8_t* data, uint16_t len) {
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

#if STATION_KIND == STATION_TEMP
// {"cmd":"settings","tempMax":X}: X must be a number from 0 to 60 (°C). Returns false if invalid.
bool applySettings(JsonDocument& doc) {
  if (!doc["soilMin"].isNull() || !doc["doseSec"].isNull()) {
    Serial.println("note: soilMin/doseSec ignored (temperature station)");
  }
  JsonVariant v = doc["tempMax"];
  if (v.isNull()) {
    Serial.println("command ignored: settings needs tempMax on a temperature station");
    return false;
  }
  if (!v.is<float>() || v.as<float>() < 0.0f || v.as<float>() > 60.0f) {
    Serial.println("command ignored: tempMax must be a number from 0 to 60");
    return false;
  }
  tempMax = v.as<float>();
  Serial.print("tempMax → ");      // print(float, 1): the cores' printf may lack %f
  Serial.println(tempMax, 1);
  return true;
}
#else
// {"cmd":"settings","soilMin":..,"doseSec":..}: either or both. soilMin whole 0–100,
// doseSec whole 1–15. If any given field is invalid, nothing changes. Returns false if invalid.
bool applySettings(JsonDocument& doc) {
  if (!doc["tempMax"].isNull()) Serial.println("note: tempMax ignored (soil station)");
  JsonVariant vMin = doc["soilMin"], vDose = doc["doseSec"];
  if (vMin.isNull() && vDose.isNull()) {
    Serial.println("command ignored: settings needs soilMin and/or doseSec on a soil station");
    return false;
  }
  if (!vMin.isNull() && (!vMin.is<int>() || vMin.as<int>() < 0 || vMin.as<int>() > 100)) {
    Serial.println("command ignored: soilMin must be a whole number from 0 to 100");
    return false;
  }
  if (!vDose.isNull() && (!vDose.is<int>() || vDose.as<int>() < 1 || vDose.as<int>() > 15)) {
    Serial.println("command ignored: doseSec must be a whole number from 1 to 15");
    return false;
  }
  if (!vMin.isNull()) soilMin = constrain(vMin.as<int>(), 0, 100);
  if (!vDose.isNull()) doseSec = constrain(vDose.as<int>(), 1, 15);
  Serial.printf("settings → soilMin %d %%, doseSec %d s\n", soilMin, doseSec);
  return true;
}
#endif

// Parses one command JSON and applies it if every field is valid. Any accepted command makes
// the station report right away, so the website sees the new state the station itself reports.
void handleCommand(const char* json) {
  Serial.print("command received: ");
  Serial.println(json);

  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, json);
  if (err) {
    Serial.printf("command ignored: not valid JSON (%s)\n", err.c_str());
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
  } else if (strcmp(cmd, "pump") == 0) {
    if (!doc["on"].is<bool>()) {
      Serial.println("command ignored: pump needs \"on\": true or false");
      return;
    }
    if (doc["on"].as<bool>()) {
      // "sec" is optional; without it the station's own run length is used
#if STATION_KIND == STATION_TEMP
      int sec = DEFAULT_RUN_SEC;
#else
      int sec = doseSec;
#endif
      if (!doc["sec"].isNull()) {
        if (!doc["sec"].is<int>() || doc["sec"].as<int>() < 1 || doc["sec"].as<int>() > 15) {
          Serial.println("command ignored: sec must be a whole number from 1 to 15");
          return;
        }
        sec = doc["sec"].as<int>();
      }
      setMode(MODE_MANUAL);          // a pump command takes over from the sensor (until "auto")
      startTimedRun(sec);
      Serial.printf("manual run for %d s\n", sec);
    } else {
      setMode(MODE_MANUAL);          // also turns the output off
    }
  } else if (strcmp(cmd, "settings") == 0) {
    if (!applySettings(doc)) return;
  } else {
    Serial.println("command ignored: cmd must be \"mode\", \"pump\" or \"settings\"");
    return;
  }
  reportNow = true;                  // confirm even if nothing changed (e.g. pump off while off)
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

// Builds one JSON reading (docs/interfaces.md), notifies the gateway and prints it.
//   TEMP: {"id","temp","hum","mode","pump","led","tempMax"}  temp/hum are null without a recent good read;
//         "pump" mirrors the output (= "led") so the dashboard's Run/Stop pump confirmation works.
//   SOIL: {"id","soil","mode","pump","soilMin","doseSec","led"}  led = red "soil dry" LED.
void sendTelemetry() {
  JsonDocument doc;
  doc["id"] = DEVICE_ID;
#if STATION_KIND == STATION_TEMP
  if (tempValid()) {
    doc["temp"] = round1(temp);
    doc["hum"] = round1(hum);
  } else {
    doc["temp"] = nullptr;           // no made-up values: the dashboard shows "no reading"
    doc["hum"] = nullptr;
  }
  doc["mode"] = mode == MODE_AUTO ? "auto" : "manual";
  doc["pump"] = outputOn ? 1 : 0;
  doc["led"] = outputOn ? 1 : 0;
  doc["tempMax"] = round1(tempMax);
#else
  if (haveSoil) doc["soil"] = soil;
  else doc["soil"] = nullptr;       // before the first read: no made-up value
  doc["mode"] = mode == MODE_AUTO ? "auto" : "manual";
  doc["pump"] = outputOn ? 1 : 0;
  doc["soilMin"] = soilMin;
  doc["doseSec"] = doseSec;
  doc["led"] = dryLed ? 1 : 0;
#endif

  char buf[TELEMETRY_MAX_LEN + 1];
  size_t n = serializeJson(doc, buf, sizeof buf);
  if (n == 0 || n >= TELEMETRY_MAX_LEN) {
    Serial.println("telemetry too long, not sent");
    return;
  }

#if STATION_KIND == STATION_SOIL
  const char* stateName[] = {"watching", "dosing", "soaking"};
  Serial.printf("raw=%d state=%s  ", rawSoil, stateName[soilState]);
#endif
  Serial.println(buf);

  if (Bluefruit.connected()) telemetry.notify(buf, n);   // also updates the readable value
  else telemetry.write(buf, n);                          // keep the read value fresh for nRF Connect
}

// Sends a reading every REPORT_MS, or right away (at most every MIN_GAP_MS) after a change
void reportIfDue() {
  unsigned long since = millis() - lastReportMs;
  if (since >= REPORT_MS || (reportNow && since >= MIN_GAP_MS)) {
    lastReportMs = millis();
    reportNow = false;
    sendTelemetry();
  }
}

// ---------------------------------------------------------------- BLE setup

// Logs the gateway connecting (one connection at a time)
void onConnect(uint16_t conn) {
  Serial.println("gateway connected");
  reportNow = true;                  // give the gateway a reading straight away
}

// Logs the disconnect; advertising restarts on its own (restartOnDisconnect below)
void onDisconnect(uint16_t conn, uint8_t reason) {
  Serial.print("gateway disconnected, reason 0x");
  Serial.println(reason, HEX);
}

// Sets up the irrigation service (telemetry notify+read, command write) and advertises as
// DEVICE_ID. The gateway finds stations by the service UUID and a name starting "PLANT-".
void setupBle() {
  Bluefruit.configPrphBandwidth(BANDWIDTH_MAX);   // allows a 247-byte MTU; must come before begin()
  Bluefruit.begin();
  Bluefruit.setName(DEVICE_ID);
  Bluefruit.Periph.setConnectCallback(onConnect);
  Bluefruit.Periph.setDisconnectCallback(onDisconnect);

  irrigation.begin();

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
  Bluefruit.Advertising.addService(irrigation);   // the gateway filters on this UUID
  Bluefruit.ScanResponse.addName();               // the name doesn't fit next to a 128-bit UUID
  Bluefruit.Advertising.restartOnDisconnect(true);// advertise again after the gateway drops
  Bluefruit.Advertising.start(0);                 // advertise forever
}

// ---------------------------------------------------------------- setup / loop

// Sets every output to a safe OFF state first, powers the sensor, then starts BLE
void setup() {
  Serial.begin(115200);

#if STATION_KIND == STATION_TEMP
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, LOW);
  if (FAN_PIN >= 0) {
    pinMode(FAN_PIN, OUTPUT);
    digitalWrite(FAN_PIN, LOW);
  }
#else
  // Motor driver: high-drive output where the core offers it, so the PN2222 gets enough base current
#ifdef OUTPUT_H0H1
  pinMode(PUMP_PIN, OUTPUT_H0H1);
#else
  pinMode(PUMP_PIN, OUTPUT);
#endif
  digitalWrite(PUMP_PIN, LOW);       // pump off before anything else
  pinMode(BLUE_LED_PIN, OUTPUT);
  digitalWrite(BLUE_LED_PIN, LOW);
  pinMode(RED_LED_PIN, OUTPUT);
  digitalWrite(RED_LED_PIN, LOW);
  analogReadResolution(12);          // 0–4095
#endif

  if (VCC_EN_PIN >= 0) {             // nice!nano: switch on the VCC pad that powers the sensor
    pinMode(VCC_EN_PIN, OUTPUT);
    digitalWrite(VCC_EN_PIN, VCC_ON_LEVEL);
  }

#if STATION_KIND == STATION_TEMP
  dht.begin();
#endif
  lastSenseMs = millis();            // first read one period from now: the DHT needs ~1 s after power-up

  setupBle();
  Serial.println(DEVICE_ID " started, advertising over BLE");
}

// One non-blocking pass: command → sensor → timed run → auto logic → report
void loop() {
  serviceCommand();
  senseIfDue();
  updateTimedRun();
  autoControl();
  reportIfDue();
}
