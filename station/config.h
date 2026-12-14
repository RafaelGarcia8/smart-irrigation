// station/config.h: settings for ONE room node of the two-room smart ventilation system.
// Both rooms run the identical station.ino and this identical file; ONLY DEVICE_ID differs:
//   room 1 → "PLANT-01", room 2 → "PLANT-02". (The PLANT-xx names predate the switch from
//   irrigation to ventilation; they stay because the gateway, AWS topics and website use them.)
//
// Board: nice!nano v2, built in the Arduino IDE as "Adafruit Feather nRF52840 Express"
// (Adafruit nRF52 core 1.7.0). Pin numbers are FEATHER Arduino numbers; the nice!nano's
// printed pad label is given next to each. Wiring: station/WIRING.md.
// Libraries: ArduinoJson 7, "DHT sensor library" by Adafruit (+ Adafruit Unified Sensor).
#pragma once

#define DEVICE_ID "PLANT-01"   // "PLANT-02" for the second room; also the BLE name the gateway looks for

// BLE UUIDs from docs/interfaces.md (the same on every node and in the gateway; never change)
#define SERVICE_UUID   "b04ee475-168d-455e-b815-bfc12dccbb47"
#define TELEMETRY_UUID "0c360fcc-a1fa-4951-808f-1bc7d79a6503"
#define COMMAND_UUID   "3116ec59-c25b-470f-b257-720b4eb163c2"

// ---------------------------------------------------------------- pins (nice!nano as Feather)
const int VCC_EN_PIN   = 25;   // internal P0.13: switches the nice!nano's VCC pad, which powers the DHT11.
const int VCC_ON_LEVEL = HIGH; // HIGH = VCC on (if VCC measures 0 V, try LOW; docs/peter-board-tasks.md 1a)
const int DHT_PIN      = 12;   // pad 008 (P0.08): DHT11 data
#define DHT_TYPE DHT11         // blue case = DHT11 (white = DHT22)

// The fan output. By default an LED stands in for the fan: pad 006 (P0.06), red LED → 330 Ω → GND.
// A real 5 V fan/motor goes on the SAME pin through a driver, never straight from the pin:
//   pin → 1 kΩ → PN2222 base; 10 kΩ base → GND (keeps it off while booting); emitter → GND;
//   collector → fan −; fan + → a SEPARATE 5 V rail (breadboard power module);
//   1N4007 across the fan, stripe to +5 V; module GND joined to board GND. Never join 3.3 V and 5 V.
const int FAN_PIN      = 11;

// Lit while the node is in MANUAL mode. RAFAEL: CONFIRM this pad is free on your board.
// Pad 011 (P0.11, Feather "SCL", unused here) = pin 23; the other free choice is pad 024 = pin 1.
const int MODE_LED_PIN = 23;

// Seeed XIAO nRF52840 alternative (board "Seeed XIAO nRF52840"); replace the pins above with:
//   VCC_EN_PIN = -1 (3V3 is always on), DHT_PIN = D2, FAN_PIN = D9, MODE_LED_PIN = D8

// ---------------------------------------------------------------- behaviour
const unsigned long SAMPLE_MS = 5000;   // read temperature + humidity and report every 5 s
const unsigned long MIN_GAP_MS = 150;   // shortest gap between two notifications (don't flood the gateway)

// AUTO rule defaults (changed at run time by {"cmd":"settings",...}; kept in RAM, not saved):
//   fan ON  when temp >= tempMax              OR  hum >= humMax
//   fan OFF when temp <= tempMax − TEMP_HYST  AND hum <= humMax − HUM_HYST
//   in between the two bands the fan keeps its state, so it doesn't flicker around a threshold.
const float TEMP_MAX_DEFAULT = 26.0;    // °C (settings range 0–50)
const float HUM_MAX_DEFAULT  = 60.0;    // % relative humidity (settings range 0–100)
const float TEMP_HYST        = 1.0;     // °C
const float HUM_HYST         = 5.0;     // %
