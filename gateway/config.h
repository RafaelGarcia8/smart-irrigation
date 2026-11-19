// gateway/config.h: settings that are safe to commit (secrets go in secrets.h)
#pragma once

// BLE UUIDs from docs/interfaces.md (must match station/config.h)
#define SERVICE_UUID   "b04ee475-168d-455e-b815-bfc12dccbb47"
#define TELEMETRY_UUID "0c360fcc-a1fa-4951-808f-1bc7d79a6503"
#define COMMAND_UUID   "3116ec59-c25b-470f-b257-720b4eb163c2"

// MQTT client ID: must match the client ARN in the IoT policy (irrigation-gateway-policy)
#define THING_NAME "irrigation-gateway"

const int MAX_STATIONS = 2;             // PLANT-01 and PLANT-02
const unsigned long RETRY_MS = 5000;    // how often to retry Wi-Fi / MQTT after a drop
const uint32_t SCAN_MS = 5000;          // length of each BLE scan

// Set to 1 to publish a fake PLANT-01 reading every 5 s while no station is connected.
// Use it to test AWS (block C, step c5) before the station is working; set back to 0 afterwards.
#define FAKE_READINGS 0
