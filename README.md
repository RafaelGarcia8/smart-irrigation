# Two-Room Smart Ventilation (ECE 413 · Make It Smart)

Two room nodes measure temperature and humidity and run a fan automatically, and a website shows each room and lets its owner control it.
Each node is an nRF52840 board with a DHT11 sensor that reads every 5 seconds, decides by itself whether its fan should run, and sends its readings over Bluetooth Low Energy (BLE) to an ESP32 gateway.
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
nRF52840 room node ×2 ──BLE──▶ ESP32 gateway ──MQTT/TLS──▶ AWS IoT Core ──rule──▶ DynamoDB (Readings)
  (DHT11, fan, mode LED)  ▲          │  ▲                        │                       │
        └── BLE command write ───────┘  └ irrigation/<id>/command ┘                       ▼
browser ◀── pages + JSON ── Express app on Lambda + API Gateway ◀──────────────────────────┘
                                   ├── MongoDB Atlas (accounts, rooms, thresholds)
                                   ├── publishes commands to AWS IoT Core
                                   └── Claude API (AI assistant, read-only)
```

| Part | Runs on | Job |
|---|---|---|
| Room node `PLANT-01` (Room 1), `PLANT-02` (Room 2) | nice!nano v2 (nRF52840), built as Adafruit Feather nRF52840 Express. TODO(second-node): confirm Room 2's board | Reads temperature and humidity every 5 s, runs the fan automatically, accepts commands over BLE, reports its state every 5 s and right after any change |
| Gateway | Classic ESP32 DevKit (board "ESP32 Dev Module") | BLE central for both nodes; publishes their JSON to `irrigation/<id>/telemetry`; subscribes to `irrigation/+/command` and writes each command only to the node named in the topic; reconnects after BLE, Wi-Fi or MQTT drops |
| AWS IoT Core + rule `irrigation_telemetry` | AWS, us-east-2 | MQTT broker with certificate (TLS) authentication; the rule stores every telemetry message in DynamoDB |
| DynamoDB table `Readings` | AWS | Every reading, keyed by `deviceId` (partition) and `ts` (sort, ms) |
| Express app (`cloud/`) | AWS Lambda `irrigation-app` behind HTTP API Gateway `irrigation-api` | Web pages, accounts, room registration, readings, commands, thresholds, AI assistant |
| MongoDB Atlas | Cloud | Users (bcrypt hashes only), rooms with their owner, name and thresholds |

### Sensors, outputs and automatic control

| Per room node | Part |
|---|---|
| Sensor | DHT11 temperature and humidity sensor (two readings: °C and % relative humidity) |
| Output 1 | Fan: a red LED stands in for it by default; a real 5 V fan can go on the same pin through a PN2222 driver (TODO(fan): which one is built) |
| Output 2 | Mode LED: lit while the node is in manual mode |

- **No good reading:** the fan turns off (fail safe), and the reading is reported with `temp`/`hum` as `null`.
- **Automatic mode:** the fan turns **on** when the temperature is at or above `tempMax` **or** the humidity is at or above `humMax`. It turns **off** only when the temperature is at or below `tempMax − 1 °C` **and** the humidity is at or below `humMax − 5 %`. In between it keeps its current state (hysteresis), so it doesn't flicker on and off around the threshold. Defaults: `tempMax` 26 °C, `humMax` 60 %.
- **Manual mode:** the fan holds the last command. A fan command switches the node to manual.
- **Back to auto:** `{"cmd":"mode","mode":"auto"}` gives control back to the sensors, and the node re-evaluates the thresholds immediately.
- **Thresholds** are changed from the dashboard with a settings command. The node keeps them in RAM, so after a power cycle it starts from the defaults until the thresholds are saved again.

### How a reading reaches the dashboard

1. The node builds a JSON reading, for example `{"id":"PLANT-01","temp":24.0,"hum":48.0,"mode":"auto","fan":0,"tempMax":26.0,"humMax":60}`, and sends it as a BLE notification on the telemetry characteristic.
2. The gateway's BLE callback copies it into a queue; `loop()` takes it out, checks the `id`, and publishes it unchanged to `irrigation/PLANT-01/telemetry`.
3. The IoT rule `SELECT *, topic(2) AS deviceId, timestamp() AS ts FROM 'irrigation/+/telemetry'` writes it to DynamoDB with the device ID taken from the topic.
4. The dashboard calls `GET /api/devices` every 5 seconds; the API looks up the user's rooms in MongoDB and the newest reading of each in DynamoDB.

### How a command reaches the right room

1. The owner presses a control on the dashboard; the page sends, for example, `POST /api/devices/PLANT-02/command` with `{"cmd":"fan","on":true}` and the token in the `X-Auth` header.
2. The API checks the token (`middleware/auth.js`), checks that PLANT-02 belongs to this user (404 otherwise), validates the command (400 otherwise), rebuilds it from the checked fields, and `cloud/lib/iot.js` publishes it with `@aws-sdk/client-iot-data-plane` to `irrigation/PLANT-02/command` only. It answers 202 with `sentAt` (the publish time), or 502 if the AWS IoT publish fails.
3. The gateway is subscribed to `irrigation/+/command`. `onMqttMessage()` reads the device ID out of the topic, finds that node's BLE connection, and writes the command to that node's command characteristic only. A command for a node that isn't connected is dropped and logged, never sent to the other one.
4. The node applies the command and immediately sends a new reading with its new mode and fan state.
5. The dashboard shows that the command was sent and is waiting for the room to confirm, changes nothing on the card, and polls every 2 s until a reading newer than `sentAt` shows the expected mode, fan state or thresholds. If none arrives within 20 s it says the room didn't confirm. The card always shows the state the node reports, not an assumed one.

## Repository layout

| Path | What it is |
|---|---|
| `station/station.ino` | Room node firmware: DHT11 reading, automatic fan control with hysteresis, manual mode, BLE service, command handling, telemetry |
| `station/config.h` | Per-node settings: `DEVICE_ID`, BLE UUIDs, pins, default thresholds and hysteresis |
| `station/WIRING.md` | Wiring for both room nodes, safety rules, optional real 5 V fan driver |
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
| `cloud/public/js/dashboard.js` | Room cards, polling, auto/manual and fan controls, threshold form, command confirmation from reported state |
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

### Hardware (same circuit for both rooms)

Pin numbers are Arduino pins with the board set to Adafruit Feather nRF52840 Express.

| Signal | nice!nano label | Arduino pin | Part |
|---|---|---|---|
| DHT11 data | 008 | 12 | DHT11 data pin (VCC from the switched VCC pin, GND) |
| Switched VCC on | P0.13 (internal) | 25 | Must be driven on so the DHT11 gets power |
| Fan output | 006 | 11 | Red LED → 330 Ω → GND standing in for the fan, or the PN2222 driver of a real 5 V fan (see `station/WIRING.md`) |
| Mode LED | 011 (confirm it is free; else 024 = pin 1) | 23 | LED → 220–330 Ω → GND, lit in manual |

Step-by-step wiring and the optional real-fan driver: `station/WIRING.md`. TODO(second-node): if Room 2 uses a different board, add its pin column. Never join the 3.3 V logic rail and a 5 V fan rail (common ground only).

### Node firmware (`station/`)

1. Arduino IDE 2, board package **Adafruit nRF52** (1.7.0), board **Adafruit Feather nRF52840 Express** (the nice!nano v2 runs Feather builds; a Seeed XIAO build doesn't run on it).
2. Libraries: Adafruit Bluefruit (comes with the board package), ArduinoJson 7.4.3, Adafruit DHT sensor library (plus Adafruit Unified Sensor).
3. In `station/config.h`, set `DEVICE_ID` (`PLANT-01` for Room 1, `PLANT-02` for Room 2; it is also the BLE name). It is the only line that differs between the two rooms. Upload.
4. Open the Serial Monitor (115200) and check that temperature and humidity are real (failed DHT reads are rejected, not sent as 0).
5. Check with the **nRF Connect** phone app: connect to the node, turn on notifications for the telemetry characteristic, and see a JSON reading every 5 s. Disconnect afterwards; a node accepts one connection.

### Gateway firmware (`gateway/`)

1. Arduino IDE 2, board package **esp32 by Espressif 3.3.13**. Do not update to 4.x: NimBLE-Arduino doesn't compile with it. Board **ESP32 Dev Module**.
2. Tools menu: **Partition Scheme → Huge APP (3MB No OTA/1MB SPIFFS)** (the sketch is close to the default limit). Use a data USB cable, not a charge-only one.
3. Libraries: NimBLE-Arduino 2.5.2, PubSubClient 2.8, ArduinoJson 7.4.3.
4. Copy `gateway/secrets.example.h` to `gateway/secrets.h` and fill it in: Wi-Fi name and password, AWS endpoint and the three certificates (`aws/apply-evan-output.sh` fills in the AWS part). Never commit `secrets.h`.
5. `FAKE_READINGS` in `gateway/config.h` must be `0` (1 only for testing AWS without a node).
6. The Serial Monitor (115200) prints a status line every 10 s: Wi-Fi, MQTT, and the connected nodes.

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
| POST | `/api/devices/:id/command` | yes | `{"cmd":"mode","mode":"auto"\|"manual"}` or `{"cmd":"fan","on":true\|false}` (a fan command switches to manual), to that room only (owner only). 202 with `sentAt`; 400 bad command; 404 not your room; 502 AWS IoT publish failed |
| PUT | `/api/devices/:id/settings` | yes | Save `tempMax` (0–50 °C) and/or `humMax` (0–100 %) in MongoDB and send them to the node. 200 with `published: true`, or `published: false` and a `warning` if the node couldn't be reached; 400 bad value |
| POST | `/api/assistant` | yes | Ask the AI assistant about your rooms (read-only); see below |

## AI device assistant (extra credit)

The **Assistant** page (`assistant.html`) answers questions about the logged-in user's rooms, such as "Which room is warmer?" or "Is the fan in Room 2 running, and why?".

- **LLM:** Claude, model `claude-opus-5-5`, through the Anthropic API (`@anthropic-ai/sdk`, low effort), called from `cloud/routes/assistant.js` on the server only; the key (`ANTHROPIC_API_KEY`) never reaches the browser.
- **How data is supplied:** for each question, `POST /api/assistant` first loads the user's rooms and thresholds from MongoDB and each room's **last 20 readings** from DynamoDB (with ISO times), then puts them as one JSON block (`<station_data>…</station_data>`) in the user message, followed by the question. A fixed system prompt tells Claude to answer only from that data, to name the room and quote its numbers, and to say plainly when the data can't answer the question (for example last month's temperature, which isn't in the data). A room whose readings can't be loaded is sent with a `readingsError`, so Claude says its data is unavailable.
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
| Rafael | Node and gateway firmware, AWS scripts, API, website, AI assistant, documentation |
| Evan | AWS account owner: ran the AWS setup and auto-deploy scripts in CloudShell, AWS console views |
| Peter | Hardware: identified the nice!nano v2, built and debugged the first DHT sensor node |

Percentages per area are in the contribution table in [docs/report.md](docs/report.md).
