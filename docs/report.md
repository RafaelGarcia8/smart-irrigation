# Two-Room Smart Ventilation: final project report

ECE 413 Web Programming and the Internet of Things, Fall 2026 · Team: Rafael, Evan, Peter

Live website: <https://l2hp5u0wmg.execute-api.us-east-2.amazonaws.com> · Pitch video: TODO: pitch video link · Demo video: TODO: demo video link · Demo login: see the README.

> **Draft status:** every section describes the code on `final/integration` (two different rooms, Dec 14). The firmware compiles for both rooms and for the gateway, but the circuits and the end-to-end behaviour have not been recorded on the hardware yet, so section 4 has no results in it: every item there is a `TODO` for evidence. Every `TODO` must be filled in or removed before submission.

## 1. Overview

Two-Room Smart Ventilation keeps two rooms comfortable without anyone watching a thermostat.
Each room has its own node that measures the room every 5 seconds and ventilates it by itself, and the two rooms are built differently to show that one system can handle different hardware.
Room 1 measures temperature and humidity with a DHT11 and runs a DC motor fan when the room gets too warm or too humid.
Room 2 measures temperature with a thermistor and opens a servo-driven vent flap when the room gets too warm.
The owner logs in to a website to see each room's latest readings, mode and fan or vent state, switch a room between automatic and manual control, turn the fan on or off or open and close the vent, change each room's thresholds, and ask an AI assistant questions about the rooms.

```
Room 1 node PLANT-01: DHT11 + motor fan  ─┐
                                          ├─ BLE ─ ESP32-S3 gateway ─ MQTT/TLS ─ AWS IoT Core
Room 2 node PLANT-02: thermistor + vent  ─┘

Readings:  node ─BLE notify─▶ gateway ─irrigation/<id>/telemetry─▶ IoT Core ─rule─▶ DynamoDB (Readings)
                                                 browser ◀─ JSON ─ Express app on Lambda ◀─ query ─┘
Commands:  browser ─▶ Express app on Lambda ─irrigation/<id>/command─▶ IoT Core ─▶ gateway
                                                 gateway ─BLE write─▶ only the node named in the topic

Express app on Lambda + API Gateway also uses:
  MongoDB Atlas (accounts, rooms, thresholds) and the Claude API (AI assistant, read-only)
```

TODO: replace or supplement this with an architecture diagram image (`docs/img/architecture.png`).

**Names kept from the first version.** The project began as a smart irrigation system, and the application changed to two-room ventilation on Dec 13. By then the AWS side was live in Evan's account, and only Evan can change it. So the names that are built into it stayed as they were: the device IDs `PLANT-01` and `PLANT-02` (which are also the nodes' BLE names), the MQTT topics `irrigation/<id>/telemetry` and `irrigation/<id>/command`, the AWS resource names (`irrigation-gateway`, `irrigation_telemetry`, `irrigation-app`, `irrigation-api`) and the repository name. They are only identifiers; nothing in the system depends on what they mean. Each room gets its readable name ("Room 1", "Room 2") from the `name` field stored with its device in MongoDB, and the website shows that name.

## 2. Implementation

### 2.1 Room nodes

Both nodes run the same sketch, `station/station.ino`, configured by `station/config.h`. One line, `#define ROOM 1` or `#define ROOM 2`, is the only difference between the two boards. From it `config.h` derives the device ID, the sensor type and the output type, and the sketch compiles only the code that room needs (`#if SENSOR_TYPE == …`, `#if OUTPUT_TYPE == …`). The ID is the node's BLE name and the `id` field in every reading, so each message identifies its node.

| | Room 1 (`PLANT-01`, `ROOM 1`) | Room 2 (`PLANT-02`, `ROOM 2`) |
|---|---|---|
| Board | nRF52840 Pro Micro (nice!nano v2 compatible), built as Adafruit Feather nRF52840 Express (Adafruit nRF52 core 1.7.0) | same |
| Sensor | DHT11 module: temperature (°C, whole degrees) and relative humidity (%) | 10 kΩ NTC thermistor in a voltage divider: temperature only (°C, one decimal) |
| Controlled output | 3–6 V DC motor with a fan blade, switched by a PN2222 transistor | SG90 servo moving a vent flap |
| Status LED | lit while the node is in manual mode | same |
| Reports | `"out":"fan"`, `temp`, `hum`, `tempMax`, `humMax` | `"out":"vent"`, `temp`, `tempMax` (no humidity fields) |

**Control logic.** `loop()` never blocks (no `delay()`); timers are `millis()` comparisons. Each pass calls `serviceCommand()`, `serviceServo()`, `sampleIfDue()` and `reportIfChanged()`.

- *Reading* (`sampleIfDue()` every `SAMPLE_MS` = 5 s → `readSensor()`): each room has its own `readSensor()`. Both sensors are powered from the board's switched 3.3 V `VCC` pad, which `setup()` turns on through `VCC_EN_PIN` (pin 25). After a failed read `readingOk` is false and `temp` (and `hum` in Room 1) is reported as `null`; an old value is never repeated.
- *Room 1 sensor:* `readSensor()` reads the DHT11 with the Adafruit DHT library. A reading counts only if it is real: the nRF52 core compiles with `-ffast-math`, so `isnan()` is always false and `isBadFloat()` checks the bit pattern instead; the all-zero result of a failed read and values outside the sensor's range are rejected too.
- *Room 2 sensor:* `readSensor()` reads the thermistor divider on `THERM_PIN` and converts the voltage to °C (see "Thermistor conversion" below). A voltage near 0 V or near 3.3 V means a wiring fault (shorted or unplugged) and counts as no reading, with the cause printed on the Serial Monitor.
- *Automatic mode* (`autoControl()`): in Room 1 the fan turns **on** when `temp ≥ tempMax` **or** `hum ≥ humMax`, and turns **off** only when `temp ≤ tempMax − TEMP_HYST` (1 °C) **and** `hum ≤ humMax − HUM_HYST` (5 %). In Room 2 the vent **opens** when `temp ≥ tempMax` and **closes** when `temp ≤ tempMax − TEMP_HYST`. Between those levels the output keeps its state. This hysteresis stops the output from switching on every reading when a value hovers at the threshold. Without a good reading the output goes off (fail safe: never act on missing data). Defaults: `tempMax` 26 °C, `humMax` 60 %.
- *Outputs:* `setOutput()` remembers the state and calls `driveOutput()` only when the state really changes, so the servo is not sent the same angle every 5 s. In Room 1 `driveOutput()` writes `OUTPUT_PIN` HIGH or LOW; in Room 2 it starts a servo move (see "Servo control" below). `setMode()` changes the mode and lights the status LED (`STATUS_LED_PIN`) in manual. Every change triggers an immediate report.
- *Manual mode:* the output stays as the last command set it (no timer). A `fan` command switches the node to manual by itself; `{"cmd":"mode","mode":"manual"}` keeps the output's current state.
- *Back to auto:* `{"cmd":"mode","mode":"auto"}` returns control to the sensor, and `setMode()` re-applies the rule at once instead of waiting for the next reading.
- *Commands:* the Bluefruit write callback `onCommand()` runs in the BLE task, so it only copies the JSON into a buffer and raises a flag; `serviceCommand()` in `loop()` passes it to `handleCommand()`, which parses it and acts only if every field is valid (a command with a missing or out-of-range field is ignored as a whole and the reason printed on the Serial Monitor). This is the same hand-off pattern as the gateway's BLE → MQTT queue. The commands are the same for both rooms: `{"cmd":"fan","on":true}` starts the fan in Room 1 and opens the vent in Room 2.
- *Settings* (`applySettings()`): `{"cmd":"settings","tempMax":…,"humMax":…}`, either or both, `tempMax` 0–50 °C and `humMax` 0–100 %. Room 2 has no humidity sensor, so it skips `humMax` (it is not stored or reported) and still applies `tempMax`. The thresholds are kept in RAM only: after a power cycle the node starts again with the defaults from `config.h`, while the website still shows the values saved in MongoDB until they are sent again.
- *Reporting* (`sendTelemetry()`): a full reading every 5 s, and `reportIfChanged()` sends one right after any change (output, mode, thresholds), at most every `MIN_GAP_MS` (150 ms), so the website can confirm a command from the state the node itself reports. `onConnect()` sends a reading as soon as the gateway connects.

Telemetry format (`docs/interfaces.md`), Room 1 then Room 2:

```json
{"id":"PLANT-01","temp":23,"hum":41,"mode":"auto","fan":0,"out":"fan","tempMax":26,"humMax":60}
{"id":"PLANT-02","temp":22.8,"mode":"auto","fan":0,"out":"vent","tempMax":26}
```

The output is always called `fan` in the JSON: 1 means the fan is running (Room 1) or the vent is open (Room 2), and `out` says which of the two it is. Room 2 sends no `hum` and no `humMax` key at all, which is how the website knows that room has no humidity sensor.

Commands: `{"cmd":"mode","mode":"auto"}`, `{"cmd":"mode","mode":"manual"}`, `{"cmd":"fan","on":true}`, `{"cmd":"fan","on":false}`, `{"cmd":"settings","tempMax":26,"humMax":60}`.

**Thermistor conversion (Room 2).** The thermistor is the lower half of a voltage divider: `VCC` (3.3 V) → 10 kΩ fixed resistor → `THERM_PIN` → thermistor → `GND`. When the room gets warmer the thermistor's resistance drops, so the pin voltage drops. `readSensor()` does the conversion in five steps:

1. It averages `THERM_SAMPLES` (8) readings of the 12-bit ADC. With the core's default internal reference a count of 4095 is 3.6 V, so `volts = average × 3.6 / 4095`.
2. `fraction = volts / THERM_SUPPLY_V` (3.3 V), which for a divider equals `Rntc / (Rfixed + Rntc)`.
3. A fraction below `THERM_MIN_FRACTION` (0.03) or above `THERM_MAX_FRACTION` (0.97) is treated as a shorted or unplugged thermistor, not as a temperature.
4. `Rntc = Rfixed × fraction / (1 − fraction)`.
5. The Beta equation gives the temperature in kelvin: `1/T = 1/T0 + ln(Rntc / R0) / B`, with `T0` = 298.15 K (25 °C), `R0` = `THERM_R_NOMINAL` (10 kΩ) and `B` = `THERM_BETA` (3950). The sketch subtracts 273.15, adds `THERM_OFFSET_C` (0 by default, for matching a reference thermometer), and rejects a result outside −20 to 80 °C.

As a check of the formula: at 25 °C the thermistor is 10 kΩ, the fraction is 0.5, the pin is at 1.65 V, and the equation returns 25 °C. TODO: compare the reading with a reference thermometer on the built board and record the offset used, if any.

**Servo control (Room 2).** A hobby servo is positioned by a pulse repeated every 20 ms whose length sets the angle. `driveOutput()` generates it with one of the nRF52840's hardware PWM units through the core's `HardwarePWM` class (`HwPWM0`): the clock divider of 128 gives 8 µs per tick, and a period of 2500 ticks gives 20 ms (50 Hz). The pulse length is mapped linearly from the angle between `SERVO_MIN_US` (544 µs at 0°) and `SERVO_MAX_US` (2400 µs at 180°), so the closed angle `VENT_CLOSED_ANGLE` (0°) is a 544 µs pulse and the open angle `VENT_OPEN_ANGLE` (90°) is a 1472 µs pulse. Because the chip's PWM hardware makes the timing, BLE activity cannot disturb it. The move does not block `loop()`: `driveOutput()` starts the pulses and returns, and `serviceServo()` switches the signal off `SERVO_MOVE_MS` (700 ms) later, so the servo does not buzz or draw current while holding a light flap. No Servo library is used (section 6, item 10).

### 2.2 Circuits

Both nodes use the same pads. Arduino pin numbers are for the board set to Feather nRF52840 Express; the names are the constants in `station/config.h`.

| Signal | Pad on the board | Arduino pin | Name in `config.h` | Room |
|---|---|---|---|---|
| Sensor power (3.3 V) | `VCC`, switched on through P0.13 | 25 | `VCC_EN_PIN` | both |
| DHT11 data | `008` | 12 | `DHT_PIN` | 1 |
| Thermistor divider midpoint | `002` (analog input A4) | 18 | `THERM_PIN` | 2 |
| Output signal | `006` | 11 | `OUTPUT_PIN` | both |
| Status LED | `011` | 23 | `STATUS_LED_PIN` | both |

**Room 1 (DHT11 + motor fan).**

- DHT11 module: `+` to `VCC`, `−` to `GND`, `S` to pad `008`.
- Status LED: pad `011` → LED → 220 Ω → `GND`.
- Fan driver: pad `006` → 1 kΩ → PN2222 base; 10 kΩ from the base to ground, which keeps the motor off while the board boots and the pin is not yet driven; emitter to ground; collector to one motor wire; the other motor wire to the 5 V rail.
- Flyback diode: a 1N4007 across the motor with its striped end on the 5 V rail, which absorbs the voltage spike when the motor is switched off.
- The pin only supplies the transistor's base current (about 2.6 mA through the 1 kΩ resistor); the motor's current comes from the 5 V rail through the transistor.

**Room 2 (thermistor + servo vent).**

- Thermistor divider: `VCC` → 10 kΩ → pad `002`, and pad `002` → thermistor → `GND`.
- Status LED: pad `011` → LED → 220 Ω → `GND`.
- SG90 servo: brown to ground, red to the 5 V rail, orange (signal) to pad `006`. The signal is 3.3 V logic.

**Power, both rooms.** The motor and the servo are powered from the ELEGOO kit's Power Supply Module set to 5 V, never from the board, whose 3.3 V regulator is too small for them. The module's ground is joined to a board `GND` pad, and that shared ground and the one signal wire are the only connections between the two supplies. Nothing on the 5 V rail touches a board pad, because the pads are not 5 V tolerant, and the sensors run on 3.3 V only.

The step-by-step build guide with a test after each stage is `station/WIRING.md`. The circuits above are as designed. TODO: photos of both built circuits and a circuit diagram image in `docs/img/`, and confirm that the built circuits match this section.

### 2.3 Gateway and BLE

The gateway is an ESP32-S3 (board "ESP32S3 Dev Module", partition scheme Huge APP) running `gateway/gateway.ino` (esp32 core 3.3.13, NimBLE-Arduino 2.5.2, PubSubClient 2.8, ArduinoJson 7.4.3). TODO(gateway-board): confirm that the board used is an ESP32-S3. Its code didn't need to change for ventilation or for the two different rooms, because it forwards readings unchanged and routes commands by topic, whatever their fields.

- **BLE interface** (agreed in `docs/interfaces.md`): one service `b04ee475-…bb47` with a telemetry characteristic (notify + read) and a command characteristic (write). MTU 247, so a ~100-byte JSON reading fits in one notification.
- **Discovery and connection:** the gateway actively scans for advertisers that offer our service UUID and whose name starts with `PLANT-`, and connects to up to two (`MAX_STATIONS`). Each connection is a slot holding the ID, the BLE client and the command characteristic. When a node disconnects, its slot is freed and scanning restarts, so it reconnects on its own.
- **Telemetry path:** the BLE notification callback runs on the NimBLE task, so it only copies the JSON into a FreeRTOS queue. `loop()` takes readings out of the queue, parses the JSON, checks that `id` contains only letters, digits and `-` (it becomes part of an MQTT topic), and publishes it unchanged to `irrigation/<id>/telemetry`.
- **Command routing:** the gateway subscribes to `irrigation/+/command`. `onMqttMessage()` extracts the ID from the topic, finds the connected node with exactly that ID, and writes the payload to that node's command characteristic only. If that node isn't connected, the command is dropped and logged; it is never sent to the other node.
- **Reconnects:** `ensureWiFi()` and `ensureMqtt()` retry every 5 s without blocking `loop()`, and `ensureMqtt()` resubscribes to the command topic after every reconnect. A status line every 10 s shows Wi-Fi, MQTT and the connected nodes.

### 2.4 AWS

All AWS resources are in one account in us-east-2, created by `aws/evan-aws.sh` (safe to re-run).

- **AWS IoT Core:** Thing `irrigation-gateway` with an X.509 certificate and the policy `irrigation-gateway-policy`, whose client ARN must match the gateway's MQTT client ID. The gateway connects with MQTT over TLS on port 8883 using the Amazon root CA, its certificate and its private key (which never leaves the team laptop).
- **IoT rule** `irrigation_telemetry`: `SELECT *, topic(2) AS deviceId, timestamp() AS ts FROM 'irrigation/+/telemetry'` writes every message to DynamoDB. Because it selects `*`, the ventilation fields (`temp`, `hum`, `fan`, `out`, `tempMax`, `humMax`) needed no AWS change, and Room 2's readings are simply stored without the humidity fields. Rule errors go to the CloudWatch log group `/irrigation/iot-errors`.
- **DynamoDB** table `Readings`: partition key `deviceId` (taken from the topic, so every record identifies its node), sort key `ts` (ms). The newest reading of a room is one `Query` with `ScanIndexForward: false`.
- **Lambda + API Gateway:** the Express app runs in Lambda `irrigation-app` through `serverless-http`, behind the HTTP API `irrigation-api` (HTTPS). Its role allows `dynamodb:Query`/`GetItem` on `Readings`, `iot:Publish` on `irrigation/*/command` and `iot:DescribeEndpoint`, nothing more.
- **Deployment:** `.github/workflows/deploy.yml` deploys `cloud/` on every push to `main` that changes it, signing in through GitHub OIDC as a role that can only update that function's code; no AWS keys are stored in GitHub. After the upload it checks that the home page answers 200 and `/api/devices` answers 401.

### 2.5 Backend APIs

The Express 5 app (`cloud/app.js`) serves the static pages and a JSON API under `/api`; every error comes back as `{"error": "..."}`. Full documentation with every error message: `docs/api.md`.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/users` | no | Register |
| POST | `/api/auth` | no | Log in, returns a token |
| GET | `/api/devices` | yes | The user's rooms with their newest readings |
| POST | `/api/devices` | yes | Register a room node |
| GET | `/api/devices/:id/readings` | yes | A room's recent readings |
| POST | `/api/devices/:id/command` | yes | Mode or fan command to one room (in Room 2 the fan command opens or closes the vent) |
| PUT | `/api/devices/:id/settings` | yes | Save and send `tempMax` and, for a room with a humidity sensor, `humMax` |
| POST | `/api/assistant` | yes | AI assistant (read-only) |

- **Command endpoint** (`POST /api/devices/:id/command`, `cloud/routes/devices.js`): checks the device ID format and that the room belongs to the logged-in user (404 `Station not found` otherwise), then validates the body strictly. It accepts exactly `{"cmd":"mode","mode":"auto"|"manual"}` or `{"cmd":"fan","on":true|false}`; anything else gets a 400 with a specific message, for example `cmd must be "mode" or "fan"`, `on must be true or false`, `A fan command has only cmd and on`, `There is no pump: …` for the old pump command, or `Change settings with PUT /api/devices/:id/settings`. The node switches itself to manual on a fan command; the API sends only the fan command. There is no separate vent command: the API does not check which output a node has, and the same fan command opens or closes Room 2's vent. The API rebuilds the command from the checked fields, so nothing else is forwarded, and `cloud/lib/iot.js` publishes it with `@aws-sdk/client-iot-data-plane` to `irrigation/<id>/command` using `IOT_ENDPOINT`. It answers **202 Accepted** with `{deviceId, command, topic, sentAt}`, because the node hasn't confirmed yet, or **502** when the AWS IoT publish fails.
- **Settings endpoint** (`PUT /api/devices/:id/settings`): accepts at least one of `tempMax` (0–50 °C) and `humMax` (0–100 %), as JSON numbers (decimals allowed) and nothing else (400 otherwise, for example `Send at least one of tempMax, humMax`, `Unknown setting: soilMin. Allowed: tempMax, humMax`, `tempMax must be a number from 0 to 50 (°C)`, `humMax must be a number from 0 to 100 (%)`), saves them on the room's MongoDB document first, then publishes `{"cmd":"settings", …}` with only the given fields. For Room 2 the dashboard sends `tempMax` alone, so that node is never sent a humidity threshold by the website. It answers 200 with `published: true`, or 200 with `published: false` and a `warning` when the thresholds were saved but AWS IoT refused the publish, so the dashboard can tell the user to save again once the room is online.

### 2.6 Accounts and authentication

- `POST /api/users` stores the username and a bcryptjs hash of the password (10 salt rounds) in MongoDB; the password itself is never stored.
- `POST /api/auth` compares the password with the hash and returns a token made with `jwt-simple`, signed with `JWT_SECRET`.
- The browser keeps the token in `localStorage` and sends it in the `X-Auth` header. `cloud/middleware/auth.js` decodes it on every protected route and sets `req.username`, or answers 401 (`Missing X-Auth header` / `Invalid JWT`). Logging out deletes the token.
- Registering rooms, reading their data, sending commands, changing thresholds and using the assistant all require the token, and every room route also checks that the device's `owner` is `req.username`, so a user can only see and control their own rooms. Device IDs are unique across all users.

### 2.7 Website

Pages in `cloud/public/`, all with the same navigation bar and mobile-first responsive styles (`css/style.css`, `pages.css`, `assistant.css`):

- **Home:** the application, the sensors and outputs in each room, what is controlled automatically, how the nodes, gateway, AWS and website connect, and each team member's contributions.
- **References:** APIs, libraries and external code with links, and how AI tools were used.
- **Register / Log in:** client-side validation (username 3+ letters, digits or `_`; password 8+ characters; matching confirmation) before calling the API.
- **Dashboard** (`dashboard.html`, `js/dashboard.js`): one card per room with temperature, humidity (only for a room that reports it), mode, fan or vent state, thresholds and last update time ("Offline?" when the newest reading is more than 30 s old); an auto/manual switch, output buttons, a back-to-auto button, and a threshold form with the same limits as the API. The page follows what each node reports rather than its ID: when a reading says `"out":"vent"` the card is labelled Vent with "Open vent" and "Close vent" buttons, otherwise Fan with "Fan on" and "Fan off", and when a reading has no `hum` or `humMax` the humidity value and the humidity threshold field are hidden. The live part of each card is rebuilt on every poll, while the controls are built once so polling never wipes what the user is typing. Clear messages when data can't be loaded, when a command can't be sent (for example a 502), when thresholds were saved but not delivered, and when a room doesn't confirm a command.
- **Assistant:** a chat box for questions about the user's rooms (section 2.9).

### 2.8 How data reaches the dashboard, and how a command reaches the right node

**Data:** node reads its sensor (DHT11 in Room 1, thermistor in Room 2) → JSON BLE notification → gateway queue → MQTT publish to `irrigation/<id>/telemetry` over TLS → IoT rule adds `deviceId` and `ts` → DynamoDB `Readings` → dashboard polls `GET /api/devices` every 5 s → API reads the user's rooms from MongoDB and each one's newest item from DynamoDB → card updates.

**Command (example: turn Room 1's fan off):**

1. The dashboard sends `POST /api/devices/PLANT-01/command` with `{"cmd":"fan","on":false}` and the `X-Auth` token.
2. The auth middleware identifies the user; the route checks that PLANT-01 is theirs and that the command is valid.
3. The API publishes to `irrigation/PLANT-01/command` and answers 202 with `sentAt`.
4. The gateway, subscribed to `irrigation/+/command`, reads `PLANT-01` from the topic and writes the payload to PLANT-01's command characteristic only. Room 2's node never receives it.
5. Room 1's node switches to manual, turns its fan off, and immediately sends a reading with `"mode":"manual","fan":0`. The same request for `PLANT-02` would close Room 2's vent and leave Room 1 alone.
6. The dashboard shows the command as sent and waiting for the room, disables that card's buttons, and changes nothing in the displayed state. It polls every 2 s until a reading with a `ts` later than `sentAt` shows the expected mode and output state; only then does it report the command as done. If no such reading arrives within 20 s, it says the room didn't confirm, instead of showing an assumed state.

### 2.9 AI device assistant (extra credit)

- **LLM:** Claude, model `claude-opus-5-5` with low effort, through the Anthropic API (`@anthropic-ai/sdk`), called only from the server (`cloud/routes/assistant.js`) with `ANTHROPIC_API_KEY`. The page (`assistant.html`, `js/assistant.js`) only sends the question.
- **How data is supplied:** for every question, `POST /api/assistant` (logged-in users only) first loads the user's rooms (device ID, name, thresholds) from MongoDB and each room's **last 20 readings** from DynamoDB, converted to ISO times. `roomContext()` and `describeReading()` rewrite them so that each room is described by what its node reports: `output` is `fan` or `vent`, each reading's `state` is running/stopped for a fan or open/closed for a vent, and `sensors` lists humidity only if the readings contain it. For Room 2 no humidity value and no humidity threshold is sent at all. This context, with the current server time, goes to Claude as one JSON block inside `<station_data>` tags in the user message, followed by the question. A fixed system prompt tells Claude to answer only from that JSON, to name the room and quote its actual numbers and times, to call each output what the data calls it, to say plainly when the data doesn't support an answer (including that a room without a humidity sensor has no humidity data), to report a room with a `readingsError` as unavailable, and to point the user to the dashboard for any change. Twenty readings cover about the last 100 seconds, so a question about last month's temperature is one the data can't answer, and the assistant says so.
- **Read-only:** Claude is given no tools, so it can only return text, and the route only reads MongoDB and DynamoDB; every change to a room still goes through the authenticated command and settings endpoints.
- **Refusals and errors:** the request enables the API's server-side refusal fallback (`fallbacks: "default"`), and if the final answer is still a refusal the user gets a polite "can't answer that" message. A question that is empty or over 500 characters gets 400; no token gets 401; Claude API failures (rate limit, overload, timeout, connection, rejected request) get 502 with a readable message; a missing or rejected API key gets 503. The SDK timeout (25 s) stays under API Gateway's 30 s limit.

## 3. File descriptions

| File | Description |
|---|---|
| `station/station.ino` | Node firmware, one sketch for both rooms: DHT11 reading with failed-read rejection (Room 1), thermistor reading, fault detection and Beta-equation conversion (Room 2), automatic control with hysteresis, motor fan output (Room 1), servo vent output through hardware PWM (Room 2), manual mode, back to auto, BLE service, command parsing, telemetry every 5 s and after every change |
| `station/config.h` | Per-node settings: `#define ROOM` (selects `DEVICE_ID`, sensor type and output type), BLE UUIDs, pins, thermistor constants, vent angles and servo pulse lengths, sample interval, default thresholds and hysteresis |
| `station/WIRING.md` | Step-by-step build guide for both circuits: parts, safety rules, wiring in stages with a test after each, and a command test table |
| `gateway/gateway.ino` | Gateway firmware: BLE scan and connections to two nodes, queue from BLE to MQTT, telemetry publishing, command routing by device ID, Wi-Fi/MQTT reconnects, status line |
| `gateway/config.h` | Gateway constants: BLE UUIDs, Thing name, `MAX_STATIONS`, retry and scan intervals, `FAKE_READINGS` test switch |
| `gateway/secrets.example.h` | Template for the git-ignored `secrets.h` (Wi-Fi, AWS endpoint, certificates) |
| `cloud/app.js` | Express app: static files, body parsing, API routes, JSON error handler |
| `cloud/server.js` | Local runner on port 3000 |
| `cloud/lambda.js` | Lambda handler wrapping the app with serverless-http |
| `cloud/db.js` | Mongoose connection to MongoDB Atlas |
| `cloud/middleware/auth.js` | X-Auth JWT check, sets `req.username` |
| `cloud/models/user.js` | User model (username, bcrypt hash) |
| `cloud/models/device.js` | Device model (`deviceId`, room name, owner, thresholds) |
| `cloud/models/reading.js` | DynamoDB query for a room's newest readings |
| `cloud/lib/iot.js` | Publishes one command to `irrigation/<id>/command` through AWS IoT (`IOT_ENDPOINT`); comments explain the routing to one node |
| `cloud/routes/users.js` | Register and log in |
| `cloud/routes/devices.js` | List and register rooms, readings, command and settings endpoints |
| `cloud/routes/assistant.js` | AI assistant endpoint: gathers the user's room data, describes each room by its reported output (fan or vent) and sensors, asks Claude, returns the answer (read-only) |
| `cloud/public/index.html` | Home page: application, sensors and outputs, automatic control, architecture, team contributions |
| `cloud/public/references.html` | References: APIs, libraries, external code, how AI tools were used |
| `cloud/public/register.html`, `login.html` | Register and log in forms |
| `cloud/public/dashboard.html` | Dashboard page (cards are built by `js/dashboard.js`) |
| `cloud/public/assistant.html` | AI assistant chat page |
| `cloud/public/js/api.js` | Token storage, authenticated requests, log out, nav on every page |
| `cloud/public/js/dashboard.js` | Room cards, polling, controls worded as Fan or Vent from the reported `out`, humidity shown only for a room that reports it, command confirmation from reported state, threshold form |
| `cloud/public/js/login.js`, `register.js` | Log in and register scripts (client-side validation) |
| `cloud/public/js/assistant.js` | Assistant chat: sends the question, shows answers with `textContent` |
| `cloud/public/css/style.css` | Mobile-first responsive base styles |
| `cloud/public/css/pages.css` | Home and references layout and nav, with media queries for tablet and desktop |
| `cloud/public/css/assistant.css` | Assistant chat layout |
| `cloud/package.json` | Node dependencies and the `start`/`dev` scripts |
| `cloud/.env.example` | Names of the local environment variables (values are never committed) |
| `cloud/requests.http` | REST Client requests for every endpoint |
| `cloud/deploy.sh` | Manual deploy from a laptop with AWS credentials |
| `aws/evan-aws.sh` | Creates all AWS resources in CloudShell; checks service access first; safe to re-run |
| `aws/make-evan-bundle.sh` | Packs code, settings and the gateway certificate request for `evan-aws.sh` |
| `aws/apply-evan-output.sh`, `aws/fill-secrets.js` | Apply the AWS output: save the certificate, fill `gateway/secrets.h`, set `IOT_ENDPOINT` |
| `aws/evan-github-deploy.sh` | Creates the GitHub OIDC deploy role |
| `.github/workflows/deploy.yml` | Auto-deploy of `cloud/` to Lambda with a health check |
| `docs/interfaces.md` | BLE UUIDs, JSON formats for each room, commands, MQTT topics |
| `docs/api.md` | API documentation |
| `docs/log.md` | Build log: problems and fixes |
| `docs/demo-video.md`, `docs/pitch-video.md` | Video scripts |
| `docs/milestone-video.md`, `docs/evan-deploy-setup.md`, `docs/peter-hardware-context.md`, `docs/peter-board-tasks.md` | Milestone video script, auto-deploy setup and hardware handoff notes from the irrigation phase |

The table matches the merged tree (`final/integration`).

## 4. Results

Nothing in this section has been recorded yet. On Dec 14 the final firmware was compiled with `arduino-cli` (both rooms and the gateway build without errors), but a successful build is not a result on hardware. Each item below needs a screenshot, a photo or a short recording, saved in `docs/img/` and embedded here with a one-sentence caption. TODO: capture all of them.

| # | Evidence needed | Shows |
|---|---|---|
| R1 | TODO: photo of both room nodes, wired, with the gateway (motor and PN2222 driver in Room 1, thermistor and servo flap in Room 2, both on the 5 V power module) | Hardware for both nodes |
| R2 | TODO: Serial Monitor of each node: Room 1 printing `temp` and `hum`, Room 2 printing `temp` with `"out":"vent"`, every 5 s | Both nodes read their sensors periodically |
| R3 | TODO: gateway Serial Monitor with `stations=2 PLANT-01 PLANT-02` and publishes from both | BLE from both nodes to the gateway |
| R4 | TODO: AWS IoT MQTT test client subscribed to `irrigation/#` with telemetry from both rooms and a command | Telemetry and commands through AWS IoT Core |
| R5 | TODO: DynamoDB `Readings` items for PLANT-01 (with `hum`) and for PLANT-02 (without) | Records stored per device |
| R6 | TODO: dashboard with both room cards updating (desktop): Room 1 labelled Fan with humidity, Room 2 labelled Vent without | Both nodes shown separately with reported state |
| R7 | TODO: dashboard on a phone and a tablet width | Responsive design |
| R8 | TODO: automatic control in Room 1: warming or breathing on the DHT11 starts the motor fan, and it stops again after the room recovers; Room 2 unchanged (video + both cards) | Automatic control, per room |
| R9 | TODO: automatic control in Room 2: pinching the thermistor opens the vent flap, and it closes again after letting go; Room 1 unchanged (video + both cards) | Automatic control, per room |
| R10 | TODO: a room's `tempMax` changed from the dashboard; the card shows the new threshold reported by the node and the output follows it | Settings, automatic control |
| R11 | TODO: manual override in each room (fan off in Room 1, vent open in Room 2): card shows waiting, then the reported state, status LED lit; back to auto restores the sensor decision; the other room unchanged throughout | Manual control, back to auto, device-specific commands, reported state |
| R12 | TODO: `GET /api/devices` without a token → 401 | Protected actions need authentication |
| R13 | TODO: error message when a command can't be sent or data can't be loaded | Error feedback |
| R14 | TODO: reconnect tests: a node unplugged and plugged back, Wi-Fi off and on, gateway reset; each recovers without touching the nodes (gateway log + DynamoDB timestamps) | Reconnects |
| R15 | TODO: assistant answering which room is warmer, whether Room 2's vent is open and why, saying Room 2 has no humidity data, and saying it can't answer last month's temperature | AI assistant |
| R16 | TODO: home and references pages | Project pages |
| R17 | TODO: Room 2's temperature next to a reference thermometer (and the `THERM_OFFSET_C` used, if any) | Thermistor conversion |

TODO: a short table of recorded readings (time, room, temp, hum, mode, output) exported from DynamoDB for a period that includes one automatic cycle per room.

## 5. Lessons learned

1. Pinning toolchain versions matters as much as the code, because the ESP32 core 4.0.0 update broke NimBLE-Arduino and only staying on 3.3.13 kept the gateway compiling.
2. Agreeing on the interfaces first (BLE UUIDs, JSON fields and MQTT topics in `docs/interfaces.md`) let the nodes, gateway, AWS and website be built separately and still fit together, and because the gateway and the IoT rule pass every field through, new sensor fields never needed an AWS change.
3. Sensor values should always be validated before they are reported, because a failed DHT read showed up as a believable 0.0 °C until we checked for NaN bits and all-zero reads.
4. It pays to identify hardware precisely before uploading, since the board we thought was a XIAO turned out to be a nice!nano v2 with a different SoftDevice and needed a different board setting.
5. Working in an AWS account we did not control taught us to write the cloud setup as one re-runnable script that checks permissions first and returns only non-secret output, which was easier to repeat than clicking through the console.
6. Least-privilege roles are practical: the Lambda can only query one table and publish to command topics, and the GitHub deploy role can only update one function's code, so no long-lived AWS keys were ever stored in the repository or in GitHub.
7. Callbacks in embedded networking code must stay short; handing BLE notifications to `loop()` through a queue instead of publishing from the callback keeps the BLE and MQTT stacks from interfering with each other.
8. Identifiers that are baked into live infrastructure should be neutral, because when the application changed, names such as `PLANT-01` and `irrigation/…` had to stay and be explained rather than renamed.
9. A library with the right name is not necessarily a library for the board: the Library Manager's Servo library did not compile for our nRF52840 build, and we only found out because we compiled the sketch instead of assuming it would work. Compiling early, and for every configuration (both rooms and the gateway), is the cheapest test there is.
10. Messages should describe the device that sent them. Once Room 2's readings carried `"out":"vent"` and simply left out the humidity fields, the dashboard and the assistant could follow the data, and no part of the cloud needed a list of which room has which hardware.
11. A microcontroller pin is a signal, not a power supply. The design therefore gives the motor and the servo their own 5 V supply, switches the motor with a transistor and a flyback diode, and joins only the grounds, so that the board's small 3.3 V regulator never has to carry a load it cannot supply.
12. One sketch with a single compile-time switch was easier to keep correct than two copies of the firmware, because the BLE service, the command handling and the reporting are shared and only the sensor and output code differ between the rooms.

## 6. Challenges and how we solved them

1. **The Seeed nRF52 core would not build on macOS.** Its upload step calls `python`, which macOS no longer provides, so we added a `platform.local.txt` in the board package folder that points the UF2 step at `/usr/bin/python3`.
2. **NimBLE-Arduino 2.5.2 failed to compile with the ESP32 core 4.0.0** (a `ble_npl_event` error). We pinned the ESP32 core to 3.3.13 and documented in the README and the log that the IDE's update to 4.x must be declined.
3. **The AWS account belongs to a university organization that blocks console passwords for IAM users**, so Rafael could not be given console access. We changed the plan so that Evan runs a single script, `aws/evan-aws.sh`, in CloudShell with a bundle Rafael prepares, and sends back a file with only the endpoint, website address and certificate.
4. **The same organization blocked DynamoDB, IoT and Lambda in every region except us-east-2**, and the first run stopped halfway at `CreateTable`. We made the script check access to each service before creating anything, accept a `REGION` setting and default to us-east-2, after which it completed with every check passing.
5. **The first node upload failed with a DFU `ClearCommError`.** Reading the bootloader's `INFO_UF2.TXT` showed that the board was a nice!nano v2 with SoftDevice S140 6.1.1 rather than a XIAO, so we built it as an Adafruit Feather nRF52840 Express.
6. **Failed DHT reads were reported as 0.0 °C.** The nRF52 cores compile with `-ffast-math`, which makes `isnan()` always false, so the firmware now checks the NaN bit pattern directly and rejects all-zero readings.
7. **The gateway was not detected by the PC.** The USB-C cable was charge-only, and switching to a data cable fixed it.
8. **Every website update needed Evan to re-run the bundle.** We set up a GitHub Actions workflow that signs in through GitHub OIDC as a role limited to updating the Lambda's code, so merging to `main` now deploys the site without anyone handling AWS keys.
9. **The application changed from smart irrigation to two-room ventilation on Dec 13, one day before the deadline, while the AWS setup was already live and could only be changed by Evan.** We kept the existing device IDs, BLE names, MQTT topics and AWS resources so that AWS needed no change, gave the rooms readable names through the device name stored in MongoDB, and re-scoped the firmware, API, dashboard, pages, assistant and documentation in parallel branches.

10. **The Arduino Servo library would not compile for the node board.** With the Library Manager's "Servo" 1.3.0 installed, the Arduino build picks it instead of the one inside the Adafruit nRF52 core, and it fails for the Feather nRF52840 build with `'g_APinDescription' was not declared`. Instead of depending on which Servo library a computer happens to have, the sketch generates the servo pulse itself with the core's `HardwarePWM` class (a 20 ms period and a pulse of 544 to 2400 µs), which is what the core's own Servo library does internally. Room 2 therefore needs no extra library at all.
11. **The two rooms became two different circuits on Dec 14** (DHT11 and a motor fan in Room 1, a thermistor and a servo vent in Room 2), after the website and the assistant had been written for two equal rooms with a fan and a humidity reading each. We kept one sketch with `#define ROOM`, kept the command format unchanged, and added one telemetry field, `out`, while Room 2 leaves out `hum` and `humMax`. The dashboard and the assistant were changed to follow those fields, so the gateway and AWS again needed no change.
12. **The rewritten firmware had not been run on the hardware when this report was drafted**, so every stage of the build guide (`station/WIRING.md`) ends with a test and the expected Serial Monitor output, and the sketch reports wiring faults by name (DHT read failed, thermistor shorted or unplugged). On Dec 14 both room builds and the gateway build compiled without errors with `arduino-cli`. TODO: record what happened when the circuits were first powered, and how any problem was fixed.

TODO: add real challenges from the final testing (two nodes at once, commands end to end, reconnect tests, motor and servo wiring) once they are logged in `docs/log.md`.

## 7. Contributions

The team agreed to split every area equally. Each column totals 100 %.

| Member | Hardware | Firmware | Cloud backend | Web app | Documentation | Demos |
|---|---|---|---|---|---|---|
| Rafael | 33⅓ % | 33⅓ % | 33⅓ % | 33⅓ % | 33⅓ % | 33⅓ % |
| Evan | 33⅓ % | 33⅓ % | 33⅓ % | 33⅓ % | 33⅓ % | 33⅓ % |
| Peter | 33⅓ % | 33⅓ % | 33⅓ % | 33⅓ % | 33⅓ % | 33⅓ % |
| **Total** | 100 % | 100 % | 100 % | 100 % | 100 % | 100 % |

## 8. References

**Course material**
- zyBooks, *ECE 413/513 Web Programming and the Internet of Things*, Fall 2026 (HTML, CSS, JavaScript, Express, MongoDB/Mongoose, token authentication, responsive design).

**Hardware and firmware**
- Adafruit nRF52 Arduino core 1.7.0, with its Bluefruit BLE library and `HardwarePWM` class (used for the servo): <https://github.com/adafruit/Adafruit_nRF52_Arduino>
- nice!nano documentation: <https://nicekeyboards.com/docs/nice-nano/>
- Adafruit DHT sensor library (Room 1): <https://github.com/adafruit/DHT-sensor-library>
- Arduino core for the ESP32 (Espressif) 3.3.13, used for the ESP32-S3 gateway: <https://github.com/espressif/arduino-esp32>
- NimBLE-Arduino: <https://github.com/h2zero/NimBLE-Arduino>
- PubSubClient: <https://github.com/knolleary/pubsubclient>
- ArduinoJson: <https://arduinojson.org/>
- nRF Connect for Mobile (Nordic Semiconductor), used to test node BLE
- Thermistor Beta (B parameter) equation used for Room 2's temperature: <https://en.wikipedia.org/wiki/Thermistor#B_or_%CE%B2_parameter_equation>
- Arduino CLI, used to compile the firmware: <https://arduino.github.io/arduino-cli/>
- ELEGOO UNO R3 "Most Complete Starter Kit": source of the DHT11 module, thermistor, PN2222, 1N4007, DC motor, SG90 servo and Power Supply Module. TODO: add a link to the kit's tutorial if its wiring was followed, and datasheet links for the PN2222, the SG90 and the thermistor (to confirm its 10 kΩ and B = 3950 values)

**Cloud and web**
- AWS IoT Core developer guide: <https://docs.aws.amazon.com/iot/latest/developerguide/>
- AWS IoT rules: <https://docs.aws.amazon.com/iot/latest/developerguide/iot-rules.html>
- Amazon DynamoDB developer guide: <https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/>
- AWS Lambda: <https://docs.aws.amazon.com/lambda/latest/dg/> · API Gateway HTTP APIs: <https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api.html>
- AWS SDK for JavaScript v3 (`client-dynamodb`, `lib-dynamodb`, `client-iot-data-plane`): <https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/>
- GitHub Actions OpenID Connect with AWS: <https://docs.github.com/en/actions/deployment/security-hardening-your-deployments/configuring-openid-connect-in-amazon-web-services>
- Express: <https://expressjs.com/> · Mongoose: <https://mongoosejs.com/> · MongoDB Atlas: <https://www.mongodb.com/atlas>
- bcryptjs: <https://github.com/dcodeIO/bcrypt.js> · jwt-simple: <https://github.com/hokaccha/node-jwt-simple> · serverless-http: <https://github.com/dougmoscrop/serverless-http> · morgan: <https://github.com/expressjs/morgan>
- Anthropic TypeScript/JavaScript SDK (`@anthropic-ai/sdk`): <https://github.com/anthropics/anthropic-sdk-typescript>

**AI tools**
- **Claude via Claude Code (Anthropic):** used throughout the project as a coding assistant. It drafted the node and gateway firmware, the AWS setup and deploy scripts, the Express API, the web pages, the API documentation, this report and the video scripts, helped debug build and AWS errors, and carried out the re-scope from irrigation to ventilation across parallel branches. Team members reviewed the code, tested it on the real hardware and AWS, and corrected it before merging; the build log records the problems found in testing. TODO: each member adds anything else they used AI tools for.
- **Claude API (Anthropic), model `claude-opus-5-5`:** used at run time by the AI device assistant (section 2.9), which sends the user's own room data as context with each question. Documentation: <https://docs.anthropic.com/>
