// station/config.h: settings for ONE plant station. The same station.ino runs on both
// stations; this file decides which one it is (ID, kind of station, pins, calibration, defaults).
//
// HOW TO USE: set STATION_SELECT below, then upload. Wiring for every choice: station/WIRING.md.
//   1 = PLANT-01, temperature station, nice!nano v2   (the milestone station, as built; DEFAULT)
//   2 = PLANT-02, soil station,        nice!nano v2   (pins must be confirmed on the board)
//   3 = PLANT-02, soil station,        Seeed XIAO nRF52840 (if the second board is a XIAO)
//
// Board to pick in the Arduino IDE:
//   nice!nano v2 → "Adafruit Feather nRF52840 Express" (Adafruit nRF52 core 1.7.0). With that
//                  board selected, pin numbers are FEATHER Arduino numbers, not the nice!nano's
//                  printed labels; each pin below gives both.
//   XIAO         → "Seeed XIAO nRF52840" (Seeed nRF52 Boards 1.1.13, the non-mbed package).
// Libraries: ArduinoJson 7 (both kinds); "DHT sensor library" by Adafruit (temperature kind only).
#pragma once

#define STATION_SELECT 1

// The two kinds of station (the code is chosen at compile time with #if STATION_KIND == ...)
#define STATION_TEMP 1   // DHT11 temperature/humidity; output = LED (+ optional fan) above tempMax
#define STATION_SOIL 2   // soil probe; output = "pump" motor dosing water when the soil is dry

// BLE UUIDs from docs/interfaces.md (the same on every station and in the gateway; never change)
#define SERVICE_UUID   "b04ee475-168d-455e-b815-bfc12dccbb47"
#define TELEMETRY_UUID "0c360fcc-a1fa-4951-808f-1bc7d79a6503"
#define COMMAND_UUID   "3116ec59-c25b-470f-b257-720b4eb163c2"

// ============================================================================ 1: PLANT-01 TEMP
#if STATION_SELECT == 1
#define DEVICE_ID    "PLANT-01"      // also the BLE name the gateway looks for
#define STATION_KIND STATION_TEMP

// nice!nano v2 built as Feather nRF52840 Express (wired and working, confirmed by Rafael)
const int VCC_EN_PIN = 25;   // internal P0.13: switches the nice!nano's VCC pad; HIGH = VCC on.
                             // The DHT is powered from VCC, so this must be HIGH. (If VCC reads
                             // 0 V on a meter, flip VCC_ON_LEVEL to LOW; docs/peter-board-tasks.md 1a.)
const int VCC_ON_LEVEL = HIGH;
const int DHT_PIN    = 12;   // label 008 (P0.08): DHT11 data
const int LED_PIN    = 11;   // label 006 (P0.06): red LED through 330 Ω to GND = the output
const int FAN_PIN    = -1;   // optional fan motor driver (PN2222 base, see WIRING.md); -1 = none
#define DHT_TYPE DHT11       // blue case = DHT11, white case = DHT22

// ============================================================================ 2: PLANT-02 SOIL (nice!nano)
#elif STATION_SELECT == 2
#define DEVICE_ID    "PLANT-02"
#define STATION_KIND STATION_SOIL

// nice!nano v2 built as Feather nRF52840 Express. RAFAEL MUST CONFIRM these on the board.
// The nice!nano only exposes three analog-capable pads: 002 (P0.02 = AIN0 = Feather A4),
// 029 (P0.29 = AIN5 = Feather A6) and 031 (P0.31 = AIN7 = Feather A7). A0–A3 of the Feather
// are NOT on any nice!nano pad, so analogRead(A0) would read nothing useful.
const int VCC_EN_PIN = 25;   // internal P0.13: VCC pad on (powers the soil probe), HIGH = on
const int VCC_ON_LEVEL = HIGH;
const int SOIL_PIN   = A4;   // label 002 (P0.02, AIN0): soil probe "S" output. Alternatives: A6 (029), A7 (031)
const int PUMP_PIN   = 23;   // label 011 (P0.11; Feather "SCL", unused here): PN2222 base via 1 kΩ.
                             // Alternative free pad: 1 (label 024, P0.24; Feather "RX")
const int BLUE_LED_PIN = 12; // label 008 (P0.08): blue LED through 220 Ω to GND = pump running
const int RED_LED_PIN  = 11; // label 006 (P0.06): red LED through 330 Ω to GND = soil dry

// ============================================================================ 3: PLANT-02 SOIL (XIAO)
#elif STATION_SELECT == 3
#define DEVICE_ID    "PLANT-02"
#define STATION_KIND STATION_SOIL

// Seeed XIAO nRF52840 (board "Seeed XIAO nRF52840"); D/A names are the XIAO's printed labels.
const int VCC_EN_PIN = -1;   // the XIAO's 3V3 pin is always on; nothing to switch
const int VCC_ON_LEVEL = HIGH;
const int SOIL_PIN   = A0;   // soil probe "S" output
const int PUMP_PIN   = D3;   // PN2222 base via 1 kΩ
const int BLUE_LED_PIN = D8; // blue LED through 220 Ω = pump running
const int RED_LED_PIN  = D9; // red LED through 330 Ω = soil dry

#else
#error "STATION_SELECT must be 1, 2 or 3"
#endif
// To make a second TEMPERATURE station instead (e.g. PLANT-02 with the kit's second DHT11),
// copy block 1, change DEVICE_ID to "PLANT-02" and the pins for that board.

// ============================================================================ behaviour (both kinds)

const unsigned long REPORT_MS  = 5000;    // a full reading at least this often
const unsigned long MIN_GAP_MS = 150;     // shortest gap between two notifications (don't flood the gateway)
const unsigned long MAX_RUN_MS = 15000;   // SAFETY: the output never runs longer than 15 s per run
const int DEFAULT_RUN_SEC      = 5;       // pump command without "sec" on a temperature station

// ---- temperature station
const unsigned long SENSE_MS_TEMP = 2500; // DHT11 read period (it needs ≥ 1 s between reads; ~25 ms per read)
const unsigned long STALE_MS      = 15000;// no good DHT read for this long → report null, output off in auto
const float TEMP_MAX_DEFAULT      = 28.0; // °C; auto: output on above this. Changed by {"cmd":"settings","tempMax":X}
const float TEMP_HYSTERESIS       = 0.5;  // °C; output turns off only below tempMax − 0.5, so a reading that
                                          // wobbles around tempMax doesn't flicker the LED on and off

// ---- soil station
const unsigned long SENSE_MS_SOIL = 1000; // soil probe read period
const unsigned long SOAK_MS       = 120000; // after a dose, wait 2 min for the water to soak in before checking again
const int SOIL_MIN_DEFAULT        = 35;   // %; auto: dose when soil is below this (settings: soilMin 0–100)
const int DOSE_SEC_DEFAULT        = 5;    // s per dose (settings: doseSec 1–15)

// Soil calibration (WIRING.md, "Calibrate the soil probe"). The kit's water-level module reads
// HIGHER when wetter. Upload, watch "raw=" on the Serial Monitor (115200 baud), and put:
//   SOIL_DRY_RAW = raw with the probe in dry soil   (→ 0 %)
//   SOIL_WET_RAW = raw with the probe in just-watered soil (→ 100 %)
// The map works in either direction, so a probe that reads lower when wet also works.
const int SOIL_DRY_RAW = 100;    // placeholder until calibrated
const int SOIL_WET_RAW = 2000;   // placeholder until calibrated (12-bit ADC: 0–4095)
