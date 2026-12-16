# Two-Room Smart Ventilation (ECE 413 · Make It Smart)

Two room nodes each measure their room and ventilate it automatically, and a website shows each room and lets its owner control it.
Both rooms are built the same way: a DHT11 measures temperature and humidity, and an LED stands in for the room's fan (lit means the fan would be running). A second LED on each node lights in manual mode.
Each node is an nRF52840 board that reads its sensor every 5 seconds, decides by itself whether its fan should run, and sends its readings over Bluetooth Low Energy (BLE) to an ESP32 gateway.
The gateway publishes the readings to AWS IoT Core over MQTT with TLS, an IoT rule stores every reading in DynamoDB, and an Express app on AWS Lambda serves the website and a JSON API.
Commands from the website (auto/manual, fan on/off, new thresholds) travel the other way, and each one reaches only the room it names.

> **Names kept from the first version:** the project started as smart irrigation. The device IDs `PLANT-01`/`PLANT-02` (also the BLE names), the MQTT topics `irrigation/<id>/…`, the AWS resource names and the repository name stay as they were, because the AWS setup is live and only Evan can change it. Rooms get their friendly names ("Room 1", "Room 2") from the station name stored with each device.

## Links

| What | Where |
|---|---|
| Live website | <https://l2hp5u0wmg.execute-api.us-east-2.amazonaws.com> (TODO: server link — confirm it is still the live URL before submitting) |
| Pitch video (≤ 5 min) | TODO: pitch video link |
| Demo video (15–20 min) | TODO: demo video link |
| API documentation | [docs/api.md](docs/api.md) |
| Project report | [docs/report.md](docs/report.md) |

Test account for the demo: username `demo`, password `plants-are-cool`.

## Architecture

```
Room 1 node PLANT-01: DHT11 + fan LED  ─┐
                                        ├─ BLE ─ ESP32 gateway ─ MQTT/TLS ─ AWS IoT Core
Room 2 node PLANT-02: DHT11 + fan LED  ─┘

Readings:  node ─BLE notify─▶ gateway ─irrigation/<id>/telemetry─▶ IoT Core ─rule─▶ DynamoDB (Readings)
                                                 browser ◀─ JSON ─ Express app on Lambda ◀─ query ─┘
Commands:  browser ─▶ Express app on Lambda ─irrigation/<id>/command─▶ IoT Core ─▶ gateway
                                                 gateway ─BLE write─▶ only the node named in the topic

Express app on Lambda + API Gateway also uses:
  MongoDB Atlas (accounts, rooms, thresholds) and the Claude API (AI assistant, read-only)
```

| Part | Runs on | Job |
|---|---|---|
| Room node `PLANT-01` (Room 1) | nRF52840 Pro Micro (nice!nano v2 compatible), built as Adafruit Feather nRF52840 Express | Reads temperature and humidity (DHT11) every 5 s, switches its fan LED automatically, accepts commands over BLE, reports its state every 5 s and right after any change |
| Room node `PLANT-02` (Room 2) | Same board, same sketch (`#define ROOM 2`) | The same circuit and behaviour as Room 1, with its own ID, thresholds and mode |
| Gateway | ESP32 DevKit, ESP32-WROOM-32 module (board "ESP32 Dev Module") | BLE central for both nodes; publishes their JSON to `irrigation/<id>/telemetry`; subscribes to `irrigation/+/command` and writes each command only to the node named in the topic; reconnects after BLE, Wi-Fi or MQTT drops |
| AWS IoT Core + rule `irrigation_telemetry` | AWS, us-east-2 | MQTT broker with certificate (TLS) authentication; the rule stores every telemetry message in DynamoDB |
| DynamoDB table `Readings` | AWS | Every reading, keyed by `deviceId` (partition) and `ts` (sort, ms) |
| Express app (`cloud/`) | AWS Lambda `irrigation-app` behind HTTP API Gateway `irrigation-api` | Web pages, accounts, room registration, readings, commands, thresholds, AI assistant |
| MongoDB Atlas | Cloud | Users (bcrypt hashes only), rooms with their owner, name and thresholds |

### Sensors, outputs and automatic control

Both rooms are the same circuit; they differ only in their device ID and in the thresholds and mode each one is given.

| | Room 1 (`PLANT-01`) and Room 2 (`PLANT-02`) |
|---|---|
| Sensor | DHT11 module: temperature (°C) and relative humidity (%) |
| Controlled output | An LED on pad `006` that stands in for the room's fan: lit = the fan would be running. The assignment allows LEDs as outputs |
| Status LED | An LED on pad `011`, lit while the node is in manual mode |
| Reported as | `"out":"fan"`; `"fan":1` = fan (LED) on |

- **No good reading:** the output turns off and the reading is reported with `temp` and `hum` as `null`. A value is never made up or repeated.
- **Automatic mode (both rooms):** the fan turns **on** when the temperature is at or above `tempMax` **or** the humidity is at or above `humMax`. It turns **off** only when the temperature is at or below `tempMax − 1 °C` **and** the humidity is at or below `humMax − 5 %`.
- In between the two levels the output keeps its current state (hysteresis), so it doesn't switch back and forth around the threshold. Defaults: `tempMax` 26 °C, `humMax` 60 %.
- **Manual mode:** the output holds the last command. A `fan` command switches the node to manual.
- **Back to auto:** `{"cmd":"mode","mode":"auto"}` gives control back to the sensor, and the node re-evaluates the thresholds immediately.
- **Thresholds** are changed from the dashboard with a settings command. The node keeps them in RAM, so after a power cycle it starts from the defaults until the thresholds are saved again.

Telemetry, one JSON object per reading (`docs/interfaces.md`):

```json
{"id":"PLANT-01","temp":23,"hum":41,"mode":"auto","fan":0,"out":"fan","tempMax":26,"humMax":60}
{"id":"PLANT-02","temp":24,"hum":38,"mode":"auto","fan":0,"out":"fan","tempMax":26,"humMax":60}
```

The numbers only show the format; they are not recorded readings.

**Optional hardware, not part of the built system.** The firmware can also build Room 2 with a thermistor (`ROOM2_SENSOR SENSOR_NTC`: temperature only, no `hum`/`humMax` in its readings) and with a servo vent flap (`ROOM2_OUTPUT OUTPUT_VENT`: `"out":"vent"`), and pad `006` can switch a real motor through a transistor. The dashboard and the assistant follow what each node reports (they label the output Fan or Vent from `out` and hide humidity for a node that sends none), so those options need no cloud change. They compile but were not built or tested; wiring notes are at the end of [`station/WIRING.md`](station/WIRING.md).

### How a reading reaches the dashboard

1. The node builds a JSON reading (examples above) and sends it as a BLE notification on the telemetry characteristic.
2. The gateway's BLE callback copies it into a queue; `loop()` takes it out, checks the `id`, and publishes it unchanged to `irrigation/<id>/telemetry`.
3. The IoT rule `SELECT *, topic(2) AS deviceId, timestamp() AS ts FROM 'irrigation/+/telemetry'` writes it to DynamoDB with the device ID taken from the topic.
4. The dashboard calls `GET /api/devices` every 5 seconds; the API looks up the user's rooms in MongoDB and the newest reading of each in DynamoDB.

### How a command reaches the right room

1. The owner presses a control on the dashboard; the page sends, for example, `POST /api/devices/PLANT-02/command` with `{"cmd":"fan","on":true}` and the token in the `X-Auth` header.
2. The API checks the token (`middleware/auth.js`), checks that PLANT-02 belongs to this user (404 otherwise), validates the command (400 otherwise), rebuilds it from the checked fields, and `cloud/lib/iot.js` publishes it with `@aws-sdk/client-iot-data-plane` to `irrigation/PLANT-02/command` only. It answers 202 with `sentAt` (the publish time), or 502 if the AWS IoT publish fails.
3. The gateway is subscribed to `irrigation/+/command`. `onMqttMessage()` reads the device ID out of the topic, finds that node's BLE connection, and writes the command to that node's command characteristic only. A command for a node that isn't connected is dropped and logged, never sent to the other one.
4. The node applies the command and immediately sends a new reading with its new mode and output state.
5. The dashboard shows that the command was sent and is waiting for the room to confirm, changes nothing on the card, and polls every 2 s until a reading newer than `sentAt` shows the expected mode, fan state, or thresholds. If none arrives within 20 s it says the room didn't confirm. The card always shows the state the node reports, not an assumed one.

## Repository layout

| Path | What it is |
|---|---|
| `station/station.ino` | Room node firmware, one sketch for both rooms: DHT11 reading with failed-read rejection, automatic control with hysteresis, on/off output pin (the fan LED), status LED, manual mode, BLE service, command handling, telemetry. Also holds the optional thermistor and servo vent code, which the built system does not use |
| `station/config.h` | Per-node settings: `#define ROOM 1` or `2` (the only line that differs between the two boards; it selects `DEVICE_ID`), `ROOM2_SENSOR`/`ROOM2_OUTPUT` (DHT11 and fan by default), BLE UUIDs, pins, default thresholds and hysteresis, and the constants for the optional thermistor and servo |
| `station/WIRING.md` | Step-by-step build guide for the node circuit (built twice), with safety rules and a test after each stage; optional hardware at the end |
| `gateway/gateway.ino` | Gateway firmware: BLE scanning and connections to two nodes, MQTT/TLS to AWS IoT Core, command routing by device ID, reconnects |
| `gateway/config.h` | Gateway settings that are safe to commit: BLE UUIDs, Thing name, retry and scan times, `FAKE_READINGS` test switch (must be `0` for the demo) |
| `gateway/secrets.example.h` | Format of `gateway/secrets.h` (Wi-Fi, AWS endpoint, certificates). The real file is git-ignored |
| `cloud/app.js` | Express app: static pages, JSON and form bodies, `/api` routes, JSON error handler |
| `cloud/server.js` | Runs the app locally on port 3000 |
| `cloud/lambda.js` | Wraps the same app for AWS Lambda with serverless-http |
| `cloud/db.js` | Connects Mongoose to MongoDB Atlas |
| `cloud/middleware/auth.js` | Checks the JWT in the `X-Auth` header and sets `req.username`; 401 otherwise |
| `cloud/models/user.js`, `device.js`, `reading.js` | User and Device (MongoDB: owner, name, thresholds); Reading queries DynamoDB newest first |
| `cloud/routes/users.js` | Register and log in |
| `cloud/routes/devices.js` | Rooms, readings, commands and thresholds |
| `cloud/routes/assistant.js` | AI device assistant: `POST /api/assistant` loads the user's room data, asks Claude, returns the answer (read-only) |
| `cloud/lib/iot.js` | Publishes one command to `irrigation/<id>/command` through AWS IoT (`IOT_ENDPOINT`) |
| `cloud/public/index.html`, `references.html` | Home page (application, sensors and outputs, automatic control, architecture, team) and references page (APIs, libraries, AI-tool use) |
| `cloud/public/register.html`, `login.html`, `dashboard.html`, `assistant.html` | Register, log in, dashboard and assistant pages |
| `cloud/public/js/api.js` | Token storage, authenticated requests, log out, nav on every page |
| `cloud/public/js/dashboard.js` | Room cards, polling, auto/manual and fan controls (worded from the reading's `out`), threshold form (humidity only for a room that reports it), command confirmation from reported state |
| `cloud/public/js/login.js`, `register.js`, `assistant.js` | Log in, register (form validation) and assistant chat scripts |
| `cloud/public/css/style.css`, `pages.css`, `assistant.css` | Mobile-first responsive styles: base, home/references pages and nav, assistant chat |
| `cloud/requests.http` | Every API request, for the VS Code REST Client extension |
| `cloud/deploy.sh` | Deploys from a laptop that has AWS credentials |
| `aws/evan-aws.sh` | Builds the whole AWS side in CloudShell (IoT Thing, policy, certificate, rule, DynamoDB, Lambda, API); safe to re-run |
| `aws/make-evan-bundle.sh`, `apply-evan-output.sh`, `fill-secrets.js` | Pack the input for `evan-aws.sh`; apply its output (certificate, endpoint) to this laptop |
| `aws/evan-github-deploy.sh`, `.github/workflows/deploy.yml` | GitHub OIDC role and the auto-deploy workflow |
| `docs/interfaces.md` | BLE UUIDs, JSON formats and MQTT topics shared by every part |
| `docs/api.md` | Every API endpoint with parameters, responses and status codes |
| `docs/report.md` | Final project report |
| `docs/demo-video.md`, `docs/pitch-video.md` | Video scripts |
| `docs/log.md` | Problems and fixes, by date |
| `docs/milestone-video.md`, `docs/evan-deploy-setup.md`, `docs/peter-*.md` | Milestone video script, auto-deploy setup, hardware handoff notes (from the irrigation phase) |

## Setup

**Secrets never go into git.** `cloud/.env`, `gateway/secrets.h`, `gateway/certs/`, `build/`, keys and certificates are git-ignored. Check with `git ls-files` before making the submission archive.

### Hardware (the same circuit in both rooms)

Pin numbers are Arduino pins with the board set to Adafruit Feather nRF52840 Express. Find each pad by the label printed on the board: some Pro Micro clones have 13 pins per side (an extra `B+`/`B−` pin), so counting pins from the end lands one pad off.

| Signal | Pad on the board | Arduino pin | Name in `config.h` | Wiring |
|---|---|---|---|---|
| Sensor power, 3.3 V | Room 1 `031`, Room 2 `029` (a pin the sketch drives HIGH) | 21 / 20 | `SENSOR_PWR_PIN` | DHT11 `+` |
| Ground | `GND` | — | — | DHT11 `−`, both LED resistors |
| DHT11 data | `002` | 18 | `DHT_PIN` | DHT11 `out` / `S` |
| Output LED (the "fan") | `006` | 11 | `OUTPUT_PIN` | pad → LED → 220–330 Ω → `GND` |
| Status LED | `011` | 23 | `STATUS_LED_PIN` | pad → LED → 220–330 Ω → `GND` |

Everything runs from the board's USB power at 3.3 V; no 5 V supply is used and nothing above 3.3 V touches a pad.

The full build guide, with safety rules, a test after every stage and how to recognise a faulty DHT11 module, is [`station/WIRING.md`](station/WIRING.md). TODO: confirm on the built boards that both circuits match this table (photo for the report).

### Node firmware (`station/`)

1. Arduino IDE 2, board package **Adafruit nRF52** (1.7.0), board **Adafruit Feather nRF52840 Express** (the nice!nano v2 runs Feather builds).
2. Libraries: Adafruit Bluefruit (comes with the board package), **ArduinoJson** 7 (7.4.3 used) and **DHT sensor library** by Adafruit (plus Adafruit Unified Sensor). No Servo library is needed, even for the optional servo output (the sketch uses the board package's own `HardwarePWM` class).
3. In `station/config.h`, set `#define ROOM 1` for the Room 1 board (`PLANT-01`) or `#define ROOM 2` for the Room 2 board (`PLANT-02`). It is the only line that differs between the two boards; the device ID (also the BLE name) follows from it. Upload (if the board doesn't show up, double-tap reset to enter the bootloader).
4. Open the Serial Monitor (115200). The node prints its ID, sensor and output once, then a JSON reading every 5 s. Check that the values are real (failed reads are reported as `null`, not as 0).
5. Check with the **nRF Connect** phone app: connect to the node, turn on notifications for the telemetry characteristic, and see a JSON reading every 5 s. Disconnect afterwards; a node accepts one connection.

The same build from a terminal with `arduino-cli` (run from the repository root, with `ROOM` set in `station/config.h` first):

```sh
arduino-cli compile --fqbn adafruit:nrf52:feather52840 station
arduino-cli upload  --fqbn adafruit:nrf52:feather52840 -p <port> station
```

`arduino-cli board list` shows the port. To build Room 2 without editing the file, add `--build-property "compiler.cpp.extra_flags=-DROOM=2"` to the compile command (`config.h` only sets `ROOM` if it isn't already defined).

### Gateway firmware (`gateway/`)

1. Arduino IDE 2, board package **esp32 by Espressif 3.3.13**. Do not update to 4.x: NimBLE-Arduino doesn't compile with it. Board **ESP32 Dev Module**.
2. Tools menu: **Partition Scheme → Huge APP (3MB No OTA/1MB SPIFFS)** (the sketch is close to the default partition's limit). Use a data USB cable, not a charge-only one.
3. Libraries: NimBLE-Arduino 2.5.2, PubSubClient 2.8, ArduinoJson 7.4.3.
4. Copy `gateway/secrets.example.h` to `gateway/secrets.h` and fill it in: Wi-Fi name and password, AWS endpoint and the three certificates (`aws/apply-evan-output.sh` fills in the AWS part). Never commit `secrets.h`.
5. `FAKE_READINGS` in `gateway/config.h` must be `0` (1 only for testing AWS without a node).
6. The Serial Monitor (115200) prints a status line every 10 s: Wi-Fi, MQTT, and the connected nodes.

With `arduino-cli` (after step 4, because the sketch needs `gateway/secrets.h`):

```sh
arduino-cli compile --fqbn "esp32:esp32:esp32:PartitionScheme=huge_app" gateway
arduino-cli upload  --fqbn "esp32:esp32:esp32:PartitionScheme=huge_app" -p <port> gateway
```

### Cloud app (`cloud/`)

1. Node.js **20.6 or newer** (for `--env-file`), and `npm install -g nodemon` for development.
2. `cd cloud && npm install`
3. Copy `.env.example` to `.env` and set these variables (values are never committed):

   | Variable | Used for |
   |---|---|
   | `MONGODB_URI` | MongoDB Atlas connection |
   | `JWT_SECRET` | Signing login tokens |
   | `IOT_ENDPOINT` | AWS IoT data endpoint for publishing commands |
   | `ANTHROPIC_API_KEY` | Claude API for the AI assistant |
   | `AWS_REGION` | Set by Lambda; defaults to `us-east-2` locally |

4. `npm run dev` (or `npm start`), then open <http://localhost:3000>.
5. API tests: open `cloud/requests.http` in VS Code with the REST Client extension and send the requests from the top down.
6. Locally the laptop has no AWS credentials, so DynamoDB readings and command publishing are unavailable and the dashboard says so; use the live site for those.

### AWS

Everything runs in Evan's AWS account, region **us-east-2** (the university organization allows only that region).

- **One-time setup:** `aws/make-evan-bundle.sh` packs the code, the cloud settings and the gateway's certificate request into `build/evan-aws.zip`, which is handed over directly (never through a chat). Evan uploads it to **CloudShell** and runs `aws/evan-aws.sh`, which creates the roles `irrigation-rule-role` and `irrigation-lambda-role`, the `Readings` table, the IoT policy, Thing `irrigation-gateway` and its certificate, the rule `irrigation_telemetry` (errors to `/irrigation/iot-errors`), the Lambda `irrigation-app` and the HTTP API `irrigation-api`. It returns `for-rafael.json` (endpoint, website, certificate; no secrets), which `aws/apply-evan-output.sh` applies. The gateway's private key never leaves the laptop.
- **Lambda permissions:** `dynamodb:Query`/`GetItem` on `Readings`, `iot:Publish` on `irrigation/*/command`, `iot:DescribeEndpoint`.
- **Auto-deploy:** `.github/workflows/deploy.yml` uploads `cloud/` (without `.env`) to `irrigation-app` on every push to `main` that changes `cloud/`, or by hand (**Actions → Deploy website → Run workflow**). It signs in through GitHub OIDC as a role that can only update that function's code (repo variable `AWS_DEPLOY_ROLE_ARN`), so no AWS keys are stored in GitHub, then checks that the home page answers 200 and `/api/devices` answers 401. Setup: `docs/evan-deploy-setup.md`.
- **Environment variables** on the Lambda (names above) can only be changed by re-running `evan-aws.sh`.

## API summary

Full parameters, responses, error messages and status codes: **[docs/api.md](docs/api.md)**. Protected routes need the token from `POST /api/auth` in the `X-Auth` header and answer 401 without it. `:id` is the device ID (`PLANT-01`, `PLANT-02`).

| Method | Path | Token | What it does |
|---|---|---|---|
| POST | `/api/users` | no | Create an account (password stored as a bcrypt hash) |
| POST | `/api/auth` | no | Log in; returns a token |
| GET | `/api/devices` | yes | The user's rooms, each with its newest reading |
| POST | `/api/devices` | yes | Register a room node (`deviceId` and a name such as "Room 1") |
| GET | `/api/devices/:id/readings?limit=` | yes | A room's newest readings (owner only, up to 100) |
| POST | `/api/devices/:id/command` | yes | `{"cmd":"mode","mode":"auto"\|"manual"}` or `{"cmd":"fan","on":true\|false}` (fan on/off; it switches the node to manual), to that room only (owner only). 202 with `sentAt`; 400 bad command; 404 not your room; 502 AWS IoT publish failed |
| PUT | `/api/devices/:id` | yes | Rename a room: `{"name":"Room 1"}` (1–40 characters). 200 with the node; 400 bad name; 404 not yours |
| PUT | `/api/devices/:id/settings` | yes | Save `tempMax` (0–50 °C) and/or `humMax` (0–100 %) in MongoDB and send them to the node. 200 with `published: true`, or `published: false` and a `warning` if the node couldn't be reached; 400 bad value |
| POST | `/api/assistant` | yes | Ask the AI assistant about your rooms (read-only); see below |

## AI device assistant (extra credit)

The **Assistant** page (`assistant.html`) answers questions about the logged-in user's rooms, such as "Which room is warmer?" or "Is the fan in Room 2 on, and why?".

- **LLM:** Claude, model `claude-opus-5-5`, through the Anthropic API (`@anthropic-ai/sdk`, low effort), called from `cloud/routes/assistant.js` on the server only; the key (`ANTHROPIC_API_KEY`) never reaches the browser.
- **How data is supplied:** for each question, `POST /api/assistant` first loads the user's rooms and thresholds from MongoDB and each room's **last 20 readings** from DynamoDB (with ISO times), rewrites them so each room is described by what its node reports (its output, `fan` in both rooms, its state running or stopped, and its humidity), then puts them as one JSON block (`<station_data>…</station_data>`) in the user message, followed by the question. A fixed system prompt tells Claude to answer only from that data, to name the room and quote its numbers, and to say plainly when the data can't answer the question (for example last month's temperature: twenty readings cover only about the last 100 seconds). A room whose readings can't be loaded is sent with a `readingsError`, so Claude says its data is unavailable.
- **Read-only:** Claude gets no tools, so it can only produce text; the route only reads MongoDB and DynamoDB. Changes go through the normal authenticated dashboard controls.
- **Refusals and errors:** the request uses the API's server-side refusal fallback (`fallbacks: "default"`); if the answer is still a refusal, the user gets a polite "can't answer that" message.

| Request | Response |
|---|---|
| `POST /api/assistant` with `X-Auth` and `{"question": "…"}` (1–500 characters) | 200 `{"answer": "…", "devices": ["PLANT-01", "PLANT-02"], "model": "…"}` |
| Missing or too-long question | 400 `{"error": "Ask a question of 1 to 500 characters"}` |
| No or bad token | 401 |
| Claude API busy, overloaded, timed out, unreachable or rejected the request | 502 with a message the page shows |
| `ANTHROPIC_API_KEY` missing or not accepted | 503 |

## Team

| Member | Contributions |
|---|---|
| Peter | Hardware: the two room nodes (boards, DHT11 sensors, fan and status LEDs); room node wiring, sensing, automatic control and BLE to the gateway; built and debugged the first DHT sensor node |
| Evan | IoT infrastructure: gateway connection to AWS IoT Core, AWS account and setup (IoT rule, DynamoDB, Lambda, API Gateway), auto-deploy |
| Rafael | Website (accounts, dashboard, device controls), REST API, AI assistant, end-to-end testing |

Percentages per area are in the contribution table in [docs/report.md](docs/report.md).
