// gateway.ino: ESP32 gateway firmware
// (Arduino IDE board package "esp32" 3.3.13; do NOT update the package to 4.x. The project's gateway
// is a classic ESP32 DevKit, board "ESP32 Dev Module"; the same code also builds for "ESP32S3 Dev
// Module". Tools → Partition Scheme → "Huge APP (3MB No OTA/1MB SPIFFS)": BLE + Wi-Fi + TLS together
// are about 1.2–1.7 MB, more than the default 1.3 MB app partition can be relied on to hold.)
//
// What it does, every pass of loop():
//   1. keeps Wi-Fi and MQTT (AWS IoT Core, TLS on port 8883) connected, retrying every 5 s
//   2. scans for plant stations advertising our BLE service and connects to up to two
//   3. publishes every BLE reading to irrigation/<id>/telemetry
//   4. forwards every MQTT command on irrigation/<id>/command to that one station over BLE
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <NimBLEDevice.h>
#include <ArduinoJson.h>
#include "config.h"
#include "secrets.h"   // Wi-Fi + AWS certificates; copy secrets.example.h and fill it in

WiFiClientSecure net;
PubSubClient mqtt(net);

// ---------------------------------------------------------------- stations

// One connected plant station
struct Station {
  char id[16];                              // "PLANT-01"; empty = free slot
  NimBLEClient* client;
  NimBLERemoteCharacteristic* command;      // where commands are written
};
Station stations[MAX_STATIONS];

// IDs end up in MQTT topics, so only allow letters, digits and '-'
bool validId(const char* id) {
  if (id == nullptr || id[0] == '\0' || strlen(id) >= sizeof(stations[0].id)) return false;
  for (const char* p = id; *p; p++) {
    if (!isalnum((unsigned char)*p) && *p != '-') return false;
  }
  return true;
}

Station* findStation(const char* id) {
  for (auto& s : stations) {
    if (s.id[0] != '\0' && strcmp(s.id, id) == 0 && s.client && s.client->isConnected()) return &s;
  }
  return nullptr;
}

Station* freeSlot() {
  for (auto& s : stations) {
    if (s.id[0] == '\0') return &s;
  }
  return nullptr;
}

int connectedCount() {
  int n = 0;
  for (auto& s : stations) {
    if (s.id[0] != '\0') n++;
  }
  return n;
}

// ---------------------------------------------------------------- BLE → MQTT queue

// Readings wait here until loop() publishes them. The BLE callback runs on the NimBLE task,
// so it must never call mqtt.publish() itself.
struct Msg { char data[240]; };
QueueHandle_t inbox;

void notifyCB(NimBLERemoteCharacteristic* chr, uint8_t* data, size_t len, bool isNotify) {
  Msg m;
  size_t n = len < sizeof(m.data) - 1 ? len : sizeof(m.data) - 1;
  memcpy(m.data, data, n);
  m.data[n] = '\0';
  xQueueSend(inbox, &m, 0);                 // drop it if the queue is full; never block BLE
}

// Publishes one reading to irrigation/<id>/telemetry, taking the id from the JSON
void publishReading(const char* json) {
  JsonDocument doc;
  if (deserializeJson(doc, json)) {
    Serial.printf("skipped broken JSON: %s\n", json);
    return;
  }
  const char* id = doc["id"] | "";
  if (!validId(id)) {
    Serial.printf("skipped reading with a bad id: %s\n", json);
    return;
  }
  char topic[64];
  snprintf(topic, sizeof topic, "irrigation/%s/telemetry", id);
  bool ok = mqtt.publish(topic, json);
  Serial.printf("%s %s %s\n", ok ? "published" : "PUBLISH FAILED", topic, json);
}

// ---------------------------------------------------------------- BLE scanning and connecting

const NimBLEAdvertisedDevice* toConnect = nullptr;   // set by the scan callback, used by loop()
volatile bool doConnect = false;

void startScan() {
  NimBLEScan* scan = NimBLEDevice::getScan();
  if (freeSlot() && !doConnect && !scan->isScanning()) {
    scan->start(SCAN_MS, false, true);
  }
}

class ClientCallbacks : public NimBLEClientCallbacks {
  void onDisconnect(NimBLEClient* client, int reason) override {
    for (auto& s : stations) {
      if (s.client == client) {
        Serial.printf("%s disconnected (reason %d), scanning again\n", s.id, reason);
        s.id[0] = '\0';                     // free the slot; the client object is reused later
        s.command = nullptr;
      }
    }
    startScan();
  }
} clientCallbacks;

class ScanCallbacks : public NimBLEScanCallbacks {
  // Called for every advertiser; we want stations with our service UUID and a PLANT- name
  void onResult(const NimBLEAdvertisedDevice* dev) override {
    if (doConnect || !dev->isAdvertisingService(NimBLEUUID(SERVICE_UUID))) return;
    std::string name = dev->getName();      // comes from the scan response (active scan)
    if (name.rfind("PLANT-", 0) != 0 || findStation(name.c_str())) return;
    Serial.printf("found %s, connecting\n", name.c_str());
    NimBLEDevice::getScan()->stop();
    toConnect = dev;
    doConnect = true;
  }

  void onScanEnd(const NimBLEScanResults& results, int reason) override {
    if (!doConnect) startScan();            // keep looking while a slot is free
  }
} scanCallbacks;

// Connects to one station, subscribes to its readings and remembers its command characteristic
bool connectToStation(const NimBLEAdvertisedDevice* dev) {
  Station* slot = freeSlot();
  if (slot == nullptr) return false;

  // Reuse a client we created before when possible
  NimBLEClient* client = NimBLEDevice::getClientByPeerAddress(dev->getAddress());
  if (client == nullptr) client = NimBLEDevice::getDisconnectedClient();
  if (client == nullptr) {
    if (NimBLEDevice::getCreatedClientCount() >= NIMBLE_MAX_CONNECTIONS) return false;
    client = NimBLEDevice::createClient();
    client->setClientCallbacks(&clientCallbacks, false);
    client->setConnectionParams(12, 12, 0, 150);
    client->setConnectTimeout(5000);
  }
  if (!client->isConnected() && !client->connect(dev)) {
    Serial.println("BLE connect failed");
    return false;
  }

  NimBLERemoteService* svc = client->getService(SERVICE_UUID);
  NimBLERemoteCharacteristic* tel = svc ? svc->getCharacteristic(TELEMETRY_UUID) : nullptr;
  NimBLERemoteCharacteristic* cmd = svc ? svc->getCharacteristic(COMMAND_UUID) : nullptr;
  if (tel == nullptr || cmd == nullptr || !tel->subscribe(true, notifyCB)) {
    Serial.println("station is missing the irrigation service or characteristics");
    client->disconnect();
    return false;
  }

  strlcpy(slot->id, dev->getName().c_str(), sizeof(slot->id));
  slot->client = client;
  slot->command = cmd;
  Serial.printf("connected to %s (MTU %u)\n", slot->id, client->getMTU());
  return true;
}

// ---------------------------------------------------------------- Wi-Fi and MQTT

unsigned long lastWifiTry = 0, lastMqttTry = 0;

// Starts a Wi-Fi reconnect at most every RETRY_MS; never blocks loop()
void ensureWiFi() {
  if (WiFi.status() == WL_CONNECTED || millis() - lastWifiTry < RETRY_MS) return;
  lastWifiTry = millis();
  Serial.printf("connecting to Wi-Fi %s\n", WIFI_SSID);
  WiFi.disconnect();
  WiFi.begin(WIFI_SSID, WIFI_PASS);
}

// MQTT command → the one station named in the topic (irrigation/<id>/command)
void onMqttMessage(char* topic, byte* payload, unsigned int len) {
  char id[16] = {0};
  if (sscanf(topic, "irrigation/%15[^/]/command", id) != 1) return;
  Station* s = findStation(id);
  if (s == nullptr) {
    Serial.printf("command for %s dropped: not connected\n", id);
    return;
  }
  bool ok = s->command->writeValue(payload, len, false);
  Serial.printf("command → %s %s: %.*s\n", id, ok ? "sent" : "FAILED", (int)len, (char*)payload);
}

// Reconnects to AWS IoT Core and resubscribes to every station's command topic
void ensureMqtt() {
  if (mqtt.connected() || WiFi.status() != WL_CONNECTED || millis() - lastMqttTry < RETRY_MS) return;
  lastMqttTry = millis();
  Serial.println("connecting to AWS IoT Core");
  if (mqtt.connect(THING_NAME)) {
    mqtt.subscribe("irrigation/+/command");
    Serial.println("MQTT connected, subscribed to irrigation/+/command");
  } else {
    // -2: TLS or network (check the endpoint and certificates); drops right away: policy
    Serial.printf("MQTT failed, state %d\n", mqtt.state());
  }
}

// ---------------------------------------------------------------- setup / loop

unsigned long lastStatus = 0, lastFake = 0;

void setup() {
  Serial.begin(115200);
  delay(500);
  Serial.println("irrigation gateway starting");

  inbox = xQueueCreate(8, sizeof(Msg));

  WiFi.mode(WIFI_STA);
  net.setCACert(AWS_CERT_CA);
  net.setCertificate(AWS_CERT_CRT);
  net.setPrivateKey(AWS_CERT_PRIVATE);
  mqtt.setServer(AWS_ENDPOINT, 8883);
  mqtt.setBufferSize(512);                  // the default 256 bytes is too small for our JSON
  mqtt.setCallback(onMqttMessage);

  NimBLEDevice::init(THING_NAME);
  NimBLEDevice::setMTU(247);                // readings are ~100 bytes; the default fits 20
  NimBLEScan* scan = NimBLEDevice::getScan();
  scan->setScanCallbacks(&scanCallbacks, false);
  scan->setInterval(100);
  scan->setWindow(100);
  scan->setActiveScan(true);                // needed to get the station's name
  startScan();
}

void loop() {
  ensureWiFi();
  ensureMqtt();
  mqtt.loop();

  if (doConnect) {
    connectToStation(toConnect);
    doConnect = false;
    startScan();                            // look for the second station
  }

  Msg m;
  while (mqtt.connected() && xQueueReceive(inbox, &m, 0) == pdTRUE) {
    publishReading(m.data);
  }

#if FAKE_READINGS
  if (mqtt.connected() && connectedCount() == 0 && millis() - lastFake > 5000) {
    lastFake = millis();
    publishReading("{\"id\":\"PLANT-01\",\"soil\":42,\"mode\":\"auto\",\"pump\":0,\"led\":0}");
  }
#endif

  if (millis() - lastStatus > 10000) {      // one status line every 10 s for the Serial Monitor
    lastStatus = millis();
    Serial.printf("status: wifi=%s mqtt=%s stations=%d",
                  WiFi.status() == WL_CONNECTED ? "ok" : "down",
                  mqtt.connected() ? "ok" : "down", connectedCount());
    for (auto& s : stations) {
      if (s.id[0] != '\0') Serial.printf(" %s", s.id);
    }
    Serial.println();
  }
}
