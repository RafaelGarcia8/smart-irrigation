// station.ino: room node firmware for the two-room smart ventilation system (final project).
// ONE sketch for both rooms. "#define ROOM" in config.h picks the device ID (ROOM 1 = PLANT-01,
// ROOM 2 = PLANT-02). As built, both rooms are the same circuit:
//   DHT11 (temperature + humidity), an LED on the output pin that stands in for the fan
//   (lit = the fan would be running), and a status LED that is lit in MANUAL mode.
// Two optional parts are supported for room 2 through config.h but are not built: an NTC
// thermistor (temperature only) instead of the DHT11, and an SG90 servo vent flap instead of the LED.
//
// Board: nRF52840 Pro Micro (nice!nano v2 compatible) built as "Adafruit Feather nRF52840 Express"
// (Adafruit nRF52 core, Bluefruit).
//
// What it does (loop() never blocks: no delay(), only millis() timers):
//   1. handles a command the gateway wrote over BLE (saved by the BLE callback, acted on in loop())
//   2. every 5 s reads the sensor, applies the AUTO rule and sends a reading
//   3. sends a reading right away after any change (output, mode, settings), so the website can
//      confirm a command from the state the node itself reports
//   4. optional vent servo output only: switches the servo signal off again once a move has finished
//
// "Output" below means the fan (the LED standing in for it) or, with the optional servo, the
// vent. In the JSON it is always "fan": 1 = fan running / vent open, 0 = fan stopped / vent
// closed; "out" says which one it is ("fan" for both rooms as built).
//
// AUTO rule (thresholds in config.h, changeable by command):
//   DHT11 nodes (both rooms as built): ON when temp >= tempMax OR hum >= humMax; OFF when
//           temp <= tempMax − TEMP_HYST AND hum <= humMax − HUM_HYST
//   optional thermistor node (no humidity): ON when temp >= tempMax; OFF when temp <= tempMax − TEMP_HYST
//   in between, the output keeps its state. No good reading → output off (safe).
// MANUAL: the output stays as the last command set it; readings are still reported.
//
// Commands (docs/interfaces.md), JSON written to the command characteristic:
//   {"cmd":"mode","mode":"auto"}   back to the sensor rule (re-evaluated immediately)
//   {"cmd":"mode","mode":"manual"} manual; the output keeps its current state
//   {"cmd":"fan","on":true}        output on (fan LED lit; optional vent: open), and MANUAL
//                                  (no timer: stays until told otherwise)
//   {"cmd":"fan","on":false}       output off (fan LED dark; optional vent: closed), and MANUAL
//   {"cmd":"settings","tempMax":26,"humMax":60}   either or both; tempMax 0–50 °C, humMax 0–100 %
//                                  (an optional thermistor node has no humidity sensor and skips humMax)
// A command with a missing or out-of-range field is ignored as a whole and the reason is printed
// on the Serial Monitor.
#include <bluefruit.h>
#include <ArduinoJson.h>
#include <string.h>
#include <math.h>
#include "config.h"
#if SENSOR_TYPE == SENSOR_DHT11
#include <DHT.h>               // "DHT sensor library" by Adafruit
#endif

// ---------------------------------------------------------------- BLE objects

BLEService        ventilation(SERVICE_UUID);
BLECharacteristic telemetry(TELEMETRY_UUID);   // node → gateway (notify + read)
BLECharacteristic command(COMMAND_UUID);       // gateway → node (write)

const uint16_t TELEMETRY_MAX_LEN = 200;        // fits the 247-byte MTU (244-byte payload) with room to spare
const uint16_t COMMAND_MAX_LEN   = 200;

// ---------------------------------------------------------------- state

enum Mode { MODE_AUTO, MODE_MANUAL };
Mode mode = MODE_AUTO;
bool outputOn = false;           // output on (fan LED lit / optional vent open); reported as "fan"

#if SENSOR_TYPE == SENSOR_DHT11
DHT dht(DHT_PIN, DHT_TYPE);
#endif
float temp = 0, hum = 0;         // latest reading (°C, %); hum is used on DHT11 nodes only
bool readingOk = false;          // false until the first good read, and after a failed read
float tempMax = TEMP_MAX_DEFAULT;
float humMax  = HUM_MAX_DEFAULT; // DHT11 nodes only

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

#if OUTPUT_TYPE == OUTPUT_VENT
// ---- optional vent servo output (OUTPUT_VENT; not built): SG90 servo as a vent flap
// A hobby servo is positioned by a pulse repeated every 20 ms; the pulse's length (about 0.5 ms to
// 2.4 ms) is the angle. Here the pulse is generated by one of the nRF52's hardware PWM units
// through the core's HardwarePWM class (HwPWM0), which is exactly what the core's own Servo
// library does inside. It is used directly because the Arduino "Servo" library from the Library
// Manager, if installed, is picked instead of the core's and does not compile for this board.
// Hardware PWM means the timing is made by the chip, not by code, so BLE activity cannot make
// the servo jitter.
//
// The signal is only kept on for SERVO_MOVE_MS after each move and is then switched off: an SG90
// that keeps receiving pulses hunts and buzzes around its target and draws current the whole
// time, and a light flap stays where the gearbox left it. If your flap is heavy enough to sag,
// raise SERVO_MOVE_MS (or make serviceServo() return at once to hold the position).
const uint32_t VENT_PWM_TOKEN   = 0x746E6556;   // 'Vent': marks HwPWM0 as ours (analogWrite/tone leave it alone)
const uint16_t SERVO_PERIOD_TICKS = 2500;       // 2500 ticks × 8 µs = 20 ms (50 Hz)
const uint16_t SERVO_TICK_US      = 8;          // 16 MHz / 128 = 125 kHz → 8 µs per tick
bool servoMoving = false;         // true while the signal is on
unsigned long servoStartMs = 0;

// Starts a move to the open or closed angle; returns at once (serviceServo() ends the move)
void driveOutput(bool on) {
  if (!HwPWM0.isOwner(VENT_PWM_TOKEN) && !HwPWM0.takeOwnership(VENT_PWM_TOKEN)) {
    Serial.println("servo: PWM unit busy, vent not moved");
    return;
  }
  int angle = constrain(on ? VENT_OPEN_ANGLE : VENT_CLOSED_ANGLE, 0, 180);
  long pulseUs = map(angle, 0, 180, SERVO_MIN_US, SERVO_MAX_US);
  HwPWM0.setMaxValue(SERVO_PERIOD_TICKS);
  HwPWM0.setClockDiv(PWM_PRESCALER_PRESCALER_DIV_128);
  HwPWM0.addPin(OUTPUT_PIN);                    // connects the pin to the PWM unit (no-op if it already is)
  HwPWM0.writePin(OUTPUT_PIN, pulseUs / SERVO_TICK_US);   // starts the pulses
  servoMoving = true;
  servoStartMs = millis();
}

// Called every loop(): SERVO_MOVE_MS after a move started, stops the pulses and parks the pin low
void serviceServo() {
  if (!servoMoving || millis() - servoStartMs < SERVO_MOVE_MS) return;
  HwPWM0.removePin(OUTPUT_PIN);   // pin is a plain output again
  HwPWM0.stop();
  digitalWrite(OUTPUT_PIN, LOW);
  servoMoving = false;
}
#else
// ---- fan output (OUTPUT_FAN; both rooms as built): a plain on/off pin. HIGH lights the LED
// that stands in for the fan, LOW turns it off.
void driveOutput(bool on) {
  digitalWrite(OUTPUT_PIN, on ? HIGH : LOW);
}
void serviceServo() {}            // nothing to do without a servo
#endif

// Turns the output on (fan LED lit / optional vent open) or off and remembers the state. The
// hardware is only driven when the state really changes (so an optional servo isn't re-sent the
// same angle every 5 s), and every change triggers an immediate report.
void setOutput(bool on) {
  if (on == outputOn) return;
  outputOn = on;
  driveOutput(on);
  reportNow = true;
  if (OUTPUT_TYPE == OUTPUT_VENT) Serial.println(on ? "vent OPEN" : "vent CLOSED");
  else Serial.println(on ? "fan ON" : "fan OFF");
}

// Changes the mode, lights the status LED in manual, and reports. Going to manual leaves the
// output as it is (manual holds the last state); going to auto re-applies the sensor rule at once.
void setMode(Mode m) {
  if (m != mode) Serial.println(m == MODE_AUTO ? "mode → auto" : "mode → manual");
  mode = m;
  digitalWrite(STATUS_LED_PIN, m == MODE_MANUAL ? HIGH : LOW);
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

#if SENSOR_TYPE == SENSOR_DHT11
// DHT11 nodes (both rooms as built). Reads the DHT11 (about 25 ms, fine for loop()). The reading counts only if it is real:
// not NaN, not the all-zero result of a failed read, and inside the sensor's physical range.
// On failure readingOk goes false and the old values are never reported.
void readSensor() {
  float t = dht.readTemperature(false, true);   // force a fresh read of the sensor
  float h = dht.readHumidity();                 // same read (the library caches it for 2 s)
  if (isBadFloat(t) || isBadFloat(h) || (t == 0.0f && h == 0.0f) ||
      t < -40.0f || t > 80.0f || h < 0.0f || h > 100.0f) {
    readingOk = false;
    Serial.println("DHT read failed (check the sensor's + and data connections: station/WIRING.md)");
    return;
  }
  temp = t;
  hum = h;
  readingOk = true;
}
#else
// Optional thermistor node (not built). Reads the thermistor divider (VCC ─ 10 kΩ ─ pin ─ NTC ─ GND)
// and converts it to °C.
//   1. average THERM_SAMPLES ADC readings (12 bit, 0..4095 = 0..3.6 V with the core's default
//      internal reference)
//   2. fraction = pin voltage / supply voltage = Rntc / (Rfixed + Rntc)
//   3. a fraction near 0 (shorted) or near 1 (unplugged) is a wiring fault → no reading
//   4. Rntc = Rfixed · fraction / (1 − fraction)
//   5. Beta equation: 1/T = 1/T0 + ln(Rntc/R0)/B, with T in kelvin and T0 = 25 °C
// On a fault readingOk goes false and the old value is never reported.
void readSensor() {
  uint32_t sum = 0;
  for (int i = 0; i < THERM_SAMPLES; i++) sum += analogRead(THERM_PIN);
  float volts = ((float)sum / THERM_SAMPLES) * 3.6f / 4095.0f;
  float fraction = volts / THERM_SUPPLY_V;
  if (fraction < THERM_MIN_FRACTION || fraction > THERM_MAX_FRACTION) {
    readingOk = false;
    Serial.print("thermistor fault: ");
    Serial.print(volts, 2);
    Serial.println(fraction < THERM_MIN_FRACTION
                     ? " V on pad 002 (shorted to GND, or the 10k resistor / VCC is missing)"
                     : " V on pad 002 (thermistor unplugged or its GND wire is missing)");
    return;
  }
  float rNtc = THERM_R_FIXED * fraction / (1.0f - fraction);
  float kelvin = 1.0f / (1.0f / 298.15f + logf(rNtc / THERM_R_NOMINAL) / THERM_BETA);
  float t = kelvin - 273.15f + THERM_OFFSET_C;
  if (isBadFloat(t) || t < THERM_MIN_C || t > THERM_MAX_C) {
    readingOk = false;
    Serial.println("thermistor reading out of range (check the divider wiring and values in config.h)");
    return;
  }
  temp = t;
  readingOk = true;
}
#endif

// ---------------------------------------------------------------- automatic control

// AUTO rule with hysteresis. ON (fan LED lit / optional vent open) as soon as a measured value
// reaches its threshold; OFF only when every measured value is clearly below (threshold minus
// hysteresis); otherwise keep the current state. DHT11 nodes (both rooms as built) use temperature
// and humidity; an optional thermistor node uses temperature only.
// Without a good reading the output goes off (fail safe: never act on missing data).
// Does nothing in MANUAL.
void autoControl() {
  if (mode != MODE_AUTO) return;
  if (!readingOk) {
    setOutput(false);
    return;
  }
  bool tooHigh  = temp >= tempMax;
  bool allClear = temp <= tempMax - TEMP_HYST;
#if HAS_HUMIDITY
  tooHigh  = tooHigh  || hum >= humMax;
  allClear = allClear && hum <= humMax - HUM_HYST;
#endif
  if (tooHigh) setOutput(true);
  else if (allClear) setOutput(false);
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
// An optional thermistor node has no humidity sensor: there humMax is skipped (not checked, not
// stored, not reported) and the rest of the command still applies.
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
#if HAS_HUMIDITY
  if (!vH.isNull() && (!vH.is<float>() || vH.as<float>() < 0.0f || vH.as<float>() > 100.0f)) {
    Serial.println("command ignored: humMax must be a number from 0 to 100");
    return false;
  }
  if (!vH.isNull()) humMax = vH.as<float>();
#else
  if (!vH.isNull()) Serial.println("settings: humMax skipped (this room has no humidity sensor)");
#endif
  if (!vT.isNull()) tempMax = vT.as<float>();
  Serial.print("settings → tempMax ");   // print(float, 1): the cores' printf may lack %f
  Serial.print(tempMax, 1);
#if HAS_HUMIDITY
  Serial.print(" °C, humMax ");
  Serial.println(humMax, 1);
#else
  Serial.println(" °C");
#endif
  autoControl();                         // new thresholds take effect at once in AUTO
  return true;
}

// Parses one command JSON and applies it if every field is valid. Any accepted command makes the
// node report right away, so the website sees the state the node itself reports.
// The "fan" command drives this node's output whatever it is: the fan LED as built, or the
// optional vent servo (on = open, off = closed).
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
    setOutput(doc["on"].as<bool>()); // fan LED on/off (optional vent: open/closed)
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
//   both rooms as built (DHT11 + fan LED): {"id","temp","hum","mode","fan","out":"fan","tempMax","humMax"}
//   optional parts change two things: a thermistor node sends no "hum"/"humMax" fields at all,
//   and a vent servo output sends "out":"vent"
// temp (and hum) are null after a failed read: a value is never made up or repeated.
void sendTelemetry() {
  JsonDocument doc;
  doc["id"] = DEVICE_ID;
  if (readingOk) doc["temp"] = round1(temp);
  else doc["temp"] = nullptr;        // the dashboard shows "no reading"
#if HAS_HUMIDITY
  if (readingOk) doc["hum"] = round1(hum);
  else doc["hum"] = nullptr;
#endif
  doc["mode"] = mode == MODE_AUTO ? "auto" : "manual";
  doc["fan"] = outputOn ? 1 : 0;     // 1 = output on (fan LED lit / optional vent open)
  doc["out"] = OUT_NAME;             // "fan" or "vent": tells the website what "fan" means here
  doc["tempMax"] = round1(tempMax);
#if HAS_HUMIDITY
  doc["humMax"] = round1(humMax);
#endif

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

// Every SAMPLE_MS: read the sensor, apply the AUTO rule, send the reading (the 5 s report).
// A failed read is tried again after READ_RETRY_MS, up to READ_ATTEMPTS times, without blocking
// loop(). If every try fails, the last good values are still reported for up to HOLD_CYCLES
// samples in a row; after that the node reports no reading and autoControl() turns the output off.
void sampleIfDue() {
  static int readTries = 0;        // failed tries so far in this sample
  static int missedSamples = 0;    // samples in a row where every try failed
  if (millis() - lastSampleMs < (readTries > 0 ? READ_RETRY_MS : SAMPLE_MS)) return;
  lastSampleMs = millis();
  bool wasOk = readingOk;
  readSensor();                    // sets readingOk; leaves temp/hum untouched when it fails
  if (readingOk) {
    readTries = 0;
    missedSamples = 0;
  } else if (++readTries < READ_ATTEMPTS) {
    readingOk = wasOk;             // not decided yet: keep the previous state and try again shortly
    return;
  } else {
    readTries = 0;
    if (wasOk && ++missedSamples <= HOLD_CYCLES) readingOk = true;   // bridge the gap with the last good values
  }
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

// Outputs off first (fan LED off, or optional vent closed; auto → status LED off), sensor powered,
// then BLE
void setup() {
  Serial.begin(115200);

#if OUTPUT_TYPE == OUTPUT_FAN && defined(OUTPUT_H0H1)
  // High-drive output mode, where the core offers it: the pin can source more current without
  // its voltage sagging. The fan LED works the same either way.
  pinMode(OUTPUT_PIN, OUTPUT_H0H1);
#else
  pinMode(OUTPUT_PIN, OUTPUT);
#endif
  digitalWrite(OUTPUT_PIN, LOW);     // output off from the first instant (fan LED dark)
  driveOutput(false);                // fan LED: writes LOW again; optional vent servo: starts a move to the closed angle (non-blocking)
  pinMode(STATUS_LED_PIN, OUTPUT);
  digitalWrite(STATUS_LED_PIN, LOW);

  pinMode(SENSOR_PWR_PIN, OUTPUT);   // power the sensor from a pin (see config.h)
  digitalWrite(SENSOR_PWR_PIN, HIGH);
  if (SENSOR_GND_PIN >= 0) {         // room 2: a second pin held LOW, a spare sensor ground (see config.h)
    pinMode(SENSOR_GND_PIN, OUTPUT);
    digitalWrite(SENSOR_GND_PIN, LOW);
  }
  if (VCC_EN_PIN >= 0) {             // genuine nice!nano: also switch on its VCC pad (harmless on clones)
    pinMode(VCC_EN_PIN, OUTPUT);
    digitalWrite(VCC_EN_PIN, VCC_ON_LEVEL);
  }
#if SENSOR_TYPE == SENSOR_DHT11
  dht.begin();
#else
  analogReadResolution(12);          // 0..4095 over 0..3.6 V (default internal reference)
#endif
  lastSampleMs = millis();           // first read 5 s from now: the DHT needs ~1 s after power-up

  setupBle();
  Serial.println(DEVICE_ID " started, advertising over BLE");
  Serial.println(SENSOR_TYPE == SENSOR_DHT11 ? "sensor: DHT11 (temp + hum)" : "sensor: NTC thermistor (temp only)");
  Serial.println(OUTPUT_TYPE == OUTPUT_VENT ? "output: vent servo" : "output: fan (LED)");
}

// One non-blocking pass: command → end of a servo move (optional vent only) → 5 s sample/report → immediate report
// after a change
void loop() {
  serviceCommand();
  serviceServo();
  sampleIfDue();
  reportIfChanged();
}
