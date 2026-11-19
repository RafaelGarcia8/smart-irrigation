// station/config.h: settings for ONE plant station. For the second station, change DEVICE_ID
// and redo the calibration. Pins are for the Seeed XIAO nRF52840.
#pragma once

#define DEVICE_ID "PLANT-01"   // also the BLE name the gateway looks for

// BLE UUIDs from docs/interfaces.md (the same on every station and in the gateway)
#define SERVICE_UUID   "b04ee475-168d-455e-b815-bfc12dccbb47"
#define TELEMETRY_UUID "0c360fcc-a1fa-4951-808f-1bc7d79a6503"
#define COMMAND_UUID   "3116ec59-c25b-470f-b257-720b4eb163c2"

// Wiring
const int SOIL_PIN = A0;   // soil sensor AOUT
const int LED_PIN  = D8;   // LED through a 330 Ω resistor to GND

// Calibration: run the sketch, then copy the "raw" values from the Serial Monitor.
// SOIL_DRY = raw value with the sensor in open air; SOIL_WET = raw value in a glass of water.
const int SOIL_DRY = 3000;
const int SOIL_WET = 1200;

// Automatic rule: below this soil %, the LED turns on ("needs water")
const int SOIL_MIN = 35;

// How often to read the sensor and send a reading
const unsigned long REPORT_MS = 5000;
