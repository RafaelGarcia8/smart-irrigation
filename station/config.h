// station/config.h: settings for ONE room node of the two-room smart ventilation system.
// Both rooms run the same station.ino. The ONLY line to change between the two boards is ROOM:
//
//   ROOM 1 → "PLANT-01"
//   ROOM 2 → "PLANT-02"
//
// As built, both rooms are the SAME circuit: a DHT11 (temperature + humidity, data on pad 002, powered from a pin: see the pins section),
// an LED on pad 006 that stands in for the fan (lit = the fan would be running), and a status
// LED on pad 011. Two more parts are supported as room 2 options but are NOT built: an NTC
// thermistor (temperature only) instead of the DHT11, and an SG90 servo vent flap instead of
// the LED (see ROOM2_SENSOR / ROOM2_OUTPUT below).
//
// (The PLANT-xx names predate the switch from irrigation to ventilation; they stay because the
// gateway, the AWS topics and the website use them.)
//
// Board: nRF52840 Pro Micro (nice!nano v2 compatible), built in the Arduino IDE as
// "Adafruit Feather nRF52840 Express" (Adafruit nRF52 core 1.7.0). Pin numbers below are the
// FEATHER's Arduino numbers; next to each is the pad label printed on the nice!nano and the nRF
// port name. Each one was checked against the core's variants/feather_nrf52840_express/variant.cpp.
// Wiring, step by step: station/WIRING.md.
// Libraries: ArduinoJson 7 and "DHT sensor library" by Adafruit (+ Adafruit Unified Sensor).
// The optional servo output needs no extra library (its pulse comes from the core's hardware PWM).
#pragma once

// ---------------------------------------------------------------- which room is this board?
#ifndef ROOM
#define ROOM 1                 // 1 = PLANT-01, 2 = PLANT-02 (both: DHT11 + LED standing in for a fan)
#endif

// Names for the choices below (don't change)
#define SENSOR_DHT11 1         // temperature + humidity
#define SENSOR_NTC   2         // temperature only (thermistor; optional, not built)
#define OUTPUT_FAN   1         // on/off pin: HIGH lights the LED that stands in for the fan
#define OUTPUT_VENT  2         // servo vent flap: closed angle = off, open angle = on (optional, not built)

#if ROOM == 1
  #define DEVICE_ID   "PLANT-01"   // also the BLE name the gateway looks for
  #define SENSOR_TYPE SENSOR_DHT11
  #define OUTPUT_TYPE OUTPUT_FAN
#elif ROOM == 2
  #define DEVICE_ID   "PLANT-02"
  // As built, room 2 is the SAME circuit as room 1: a DHT11 and an LED on pad 006 that stands
  // in for the fan (on = the fan would be running). The firmware also supports a thermistor
  // (SENSOR_NTC, temperature only) and a servo vent flap (OUTPUT_VENT) for this room: change the
  // two defines below if those parts are fitted. The website follows whatever the node reports.
  #ifndef ROOM2_SENSOR
  #define ROOM2_SENSOR SENSOR_DHT11
  #endif
  #ifndef ROOM2_OUTPUT
  #define ROOM2_OUTPUT OUTPUT_FAN
  #endif
  #define SENSOR_TYPE ROOM2_SENSOR
  #define OUTPUT_TYPE ROOM2_OUTPUT
#else
  #error "ROOM must be 1 or 2 (station/config.h)"
#endif

// What the telemetry says in "out", and whether this node has a humidity value at all
// (as built: "fan" and yes for both rooms; "vent" / no only with the optional parts)
#define OUT_NAME     (OUTPUT_TYPE == OUTPUT_VENT ? "vent" : "fan")
#define HAS_HUMIDITY (SENSOR_TYPE == SENSOR_DHT11)

// BLE UUIDs from docs/interfaces.md (the same on every node and in the gateway; never change)
#define SERVICE_UUID   "b04ee475-168d-455e-b815-bfc12dccbb47"
#define TELEMETRY_UUID "0c360fcc-a1fa-4951-808f-1bc7d79a6503"
#define COMMAND_UUID   "3116ec59-c25b-470f-b257-720b4eb163c2"

// ---------------------------------------------------------------- pins
//                                  Arduino   nice!nano pad   nRF name   used for
// Every node:
// The DHT11 is powered from a GPIO pin. As built, both rooms use jumper wires:
//   room 1 (13-pin clone board):   "+" to pad 031, data to pad 002, "−" to GND
//   room 2 (genuine nice!nano):    "+" to pad 029, data to pad 002, "−" to GND
// Room 2's sketch also holds pad 115 LOW. That allows a DHT11 to be plugged in beside the board
// with no jumpers ("+" on 029, data on 002, "−" on 115); this layout was tried but is not the
// one in use, and with nothing connected to pad 115 it has no effect.
#if ROOM == 1
const int SENSOR_PWR_PIN = 21;   // 21        "031"           P0.31      sensor supply: driven HIGH (3.3 V) to power the DHT11's "+"
const int SENSOR_GND_PIN = -1;   //                                      -1 = not used: "−" goes to a real GND
#else
const int SENSOR_PWR_PIN = 20;   // 20        "029"           P0.29      sensor supply: driven HIGH (3.3 V)
const int SENSOR_GND_PIN = 3;    // 3         "115"           P1.15      driven LOW: spare sensor ground (nothing connected as built)
#endif
                                 //                                      On our clone boards the "VCC" pad gave no usable power, and
                                 //                                      a DHT11 draws under 3 mA, which a GPIO pin can supply.
const int VCC_EN_PIN     = 25;   // 25        (no pad)        P0.13      on a genuine nice!nano this switches the "VCC" pad (unused as built)
const int VCC_ON_LEVEL   = HIGH; //                                      HIGH = VCC on
const int OUTPUT_PIN     = 11;   // 11        "006"           P0.06      fan output: the LED (through its resistor) that stands in for the fan
                                 //                                      optional vent servo: its signal (orange wire)
const int STATUS_LED_PIN = 23;   // 23        "011"           P0.11      status LED: lit while the node is in MANUAL mode
// DHT11 nodes (both rooms as built):
const int DHT_PIN        = 18;   // 18        "002"           P0.02      DHT11 data. (Pad "008" was tried first: with the DHT11 on it
                                 //                                      the clone board would not start up on USB.)
#define DHT_TYPE DHT11           // blue case = DHT11 (white = DHT22)
// Optional thermistor node only (not built):
const int THERM_PIN      = 18;   // 18 (A4)   "002"           P0.02/AIN0 thermistor divider midpoint (analog input)
// Do not use pad "004" for anything analog (battery divider on the nice!nano), and keep
// pads "115"/"010"/"009" free: the Feather build drives P1.15 as its red LED and P0.09/P0.10 are NFC.

// Seeed XIAO nRF52840 alternative (board "Seeed XIAO nRF52840"); replace the pins above with:
//   VCC_EN_PIN = -1 (3V3 is always on), DHT_PIN = D2, OUTPUT_PIN = D9, STATUS_LED_PIN = D8, THERM_PIN = A0

// ---------------------------------------------------------------- optional thermistor (SENSOR_NTC; not built)
// Only used when ROOM2_SENSOR is SENSOR_NTC.
// Circuit: VCC (3.3 V) ── 10 kΩ ──┬── NTC ── GND      (the junction ┬ goes to THERM_PIN)
// Warmer → the NTC's resistance drops → the pin voltage drops.
const float THERM_SUPPLY_V   = 3.3;      // voltage at the top of the divider (the VCC pad)
const float THERM_R_FIXED    = 10000.0;  // the fixed resistor, Ω
const float THERM_R_NOMINAL  = 10000.0;  // NTC resistance at 25 °C, Ω (the kit's part is 10 kΩ)
const float THERM_BETA       = 3950.0;   // NTC B constant (kit part ≈ 3950)
const float THERM_OFFSET_C   = 0.0;      // add this to the result to match a reference thermometer
const int   THERM_SAMPLES    = 8;        // ADC readings averaged per sample (takes well under 1 ms)
// A reading outside this window is a fault, not a temperature: pin near 0 V = thermistor shorted
// (or the 10 kΩ missing), pin near 3.3 V = thermistor unplugged/open.
const float THERM_MIN_FRACTION = 0.03;   // of THERM_SUPPLY_V (≈ 0.1 V; a 10 k NTC only gets there above ~125 °C)
const float THERM_MAX_FRACTION = 0.97;   // (≈ 3.2 V; only below about −40 °C)
const float THERM_MIN_C = -20.0;         // plausible room range; anything outside is treated as a fault
const float THERM_MAX_C = 80.0;

// ---------------------------------------------------------------- optional vent servo (OUTPUT_VENT, SG90; not built)
// Only used when ROOM2_OUTPUT is OUTPUT_VENT.
const int VENT_CLOSED_ANGLE = 0;         // degrees, flap shut  ("fan":0)
const int VENT_OPEN_ANGLE   = 90;        // degrees, flap open  ("fan":1). Swap or adjust to suit your flap.
const unsigned long SERVO_MOVE_MS = 700; // the signal stays on this long per move, then is switched off
const int SERVO_MIN_US = 544;            // pulse length for 0°, µs   (same values as the Arduino Servo
const int SERVO_MAX_US = 2400;           // pulse length for 180°, µs  library, which suit the SG90)

// ---------------------------------------------------------------- behaviour
// A DHT11 read sometimes fails (about half of single reads did on our boards), so a failed read
// is retried, and a short gap is bridged with the last good values.
const int READ_ATTEMPTS = 3;                 // tries per sample before the sample counts as failed
const unsigned long READ_RETRY_MS = 1100;    // wait between tries (a DHT11 needs at least 1 s between reads)
const int HOLD_CYCLES = 6;                   // failed samples in a row (about 30 s) that still report the last good values;
                                             // after that the node reports no reading and turns the output off
const unsigned long SAMPLE_MS = 5000;   // read the sensor and report every 5 s
const unsigned long MIN_GAP_MS = 150;   // shortest gap between two notifications (don't flood the gateway)

// AUTO rule defaults (changed at run time by {"cmd":"settings",...}; kept in RAM, not saved):
//   DHT11 nodes (both rooms as built):
//           output ON  when temp >= tempMax              OR  hum >= humMax
//           output OFF when temp <= tempMax − TEMP_HYST  AND hum <= humMax − HUM_HYST
//   optional thermistor node (no humidity): ON when temp >= tempMax, OFF when temp <= tempMax − TEMP_HYST
//   in between the two bands the output keeps its state, so it doesn't chatter around a threshold.
const float TEMP_MAX_DEFAULT = 26.0;    // °C (settings range 0–50)
const float HUM_MAX_DEFAULT  = 60.0;    // % relative humidity (settings range 0–100); DHT11 nodes only
const float TEMP_HYST        = 1.0;     // °C
const float HUM_HYST         = 5.0;     // %
