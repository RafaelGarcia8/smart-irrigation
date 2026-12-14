# Smart Irrigation (ECE 413 · Make It Smart)

Two plant stations sense their plant and water it automatically, and a website shows each station and lets its owner control it.
Each station is an nRF52840 board that reads its sensors every 5 seconds, runs its own automatic control, and sends its readings over Bluetooth Low Energy (BLE) to an ESP32-S3 gateway.
The gateway publishes the readings to AWS IoT Core over MQTT with TLS, an IoT rule stores every reading in DynamoDB, and an Express app on AWS Lambda serves the website and a JSON API.
Commands from the website (auto/manual, run or stop the pump, new settings) travel the other way, and each one reaches only the station it names.

## Links

| What | Where |
|---|---|
| Live website | <https://l2hp5u0wmg.execute-api.us-east-2.amazonaws.com> (TODO: server link — confirm it is still the live URL before submitting) |
| Pitch video (≤ 5 min) | TODO: pitch video link |
| Demo video (15–20 min) | TODO: demo video link |
| API documentation | [docs/api.md](docs/api.md) |
| Project report | [docs/report.md](docs/report.md) |

**Demo account** (has both stations registered and recent readings): username `demo`, password `plants-are-cool`.

## Architecture

```
nRF52840 station ×2 ──BLE──▶ ESP32-S3 gateway ──MQTT/TLS──▶ AWS IoT Core ──rule──▶ DynamoDB (Readings)
       ▲                            │  ▲                          │                       │
       └──── BLE command write ─────┘  └── irrigation/<id>/command ┘                       ▼
browser ◀── pages + JSON ── Express app on Lambda + API Gateway ◀──────────────────────────┘
                                   ├── MongoDB Atlas (accounts, stations, settings)
                                   ├── publishes commands to AWS IoT Core
                                   └── Claude API (AI assistant, read-only)
```

| Part | Runs on | Job |
|---|---|---|
| Plant station `PLANT-01`, `PLANT-02` | nRF52840 (TODO(hardware): exact board per station) | Reads its sensors every 5 s, runs automatic control, drives its outputs, accepts commands over BLE, reports its state every 5 s and right after any change |
| Gateway | ESP32-S3 DevKitC-1 | BLE central for both stations; publishes their JSON to `irrigation/<id>/telemetry`; subscribes to `irrigation/+/command` and writes each command only to the station named in the topic; reconnects after BLE, Wi-Fi or MQTT drops |
| AWS IoT Core + rule `irrigation_telemetry` | AWS, us-east-2 | MQTT broker with certificate (TLS) authentication; the rule stores every telemetry message in DynamoDB |
| DynamoDB table `Readings` | AWS | Every reading, keyed by `deviceId` (partition) and `ts` (sort, ms) |
| Express app (`cloud/`) | AWS Lambda `irrigation-app` behind HTTP API Gateway `irrigation-api` | Web pages, accounts, station registration, readings, commands, settings, AI assistant |
| MongoDB Atlas | Cloud | Users (bcrypt hashes only), stations and their owners and settings |

### Sensors, outputs and automatic control

TODO(hardware): fill in the final parts per station once the inventory is confirmed (sensor models, pump/LED/actuator, power).

| Station | Sensors | Outputs |
|---|---|---|
| PLANT-01 | TODO(hardware) | TODO(hardware) |
| PLANT-02 | TODO(hardware) | TODO(hardware) |

**Automatic mode** (agreed design; firmware in `station/`): the station starts in *Watching* with the pump off. When the soil moisture drops below `soilMin` and there is enough water, it switches to *Dosing* and runs the pump for `doseSec` seconds, then *Soaking* (pump off for 2 minutes so the water spreads) and back to *Watching*.
**Manual mode:** the pump stays off until a `pump` command runs it for 1–15 seconds; a pump command also switches the station to manual. A "back to auto" command (`{"cmd":"mode","mode":"auto"}`) gives control back to the sensors.
**Safety, in firmware, in both modes:** pump off when the water is low or the level sensor gives no echo, at most 15 s per run, `doseSec` clamped to 1–15 and `soilMin` to 0–100.
If the stations use the temperature variant, the same modes and commands apply with `tempMax` as the setting and the LED/actuator as the output (TODO(hardware): keep only the variant that is built).

### How a reading reaches the dashboard

1. The station builds a JSON reading, for example `{"id":"PLANT-01","soil":41,"water":72,"mode":"auto","pump":0,"soilMin":35,"doseSec":5}`, and sends it as a BLE notification on the telemetry characteristic.
2. The gateway's BLE callback copies it into a queue; `loop()` takes it out, checks the `id`, and publishes it unchanged to `irrigation/PLANT-01/telemetry`.
3. The IoT rule `SELECT *, topic(2) AS deviceId, timestamp() AS ts FROM 'irrigation/+/telemetry'` writes it to DynamoDB with the station ID taken from the topic.
4. The dashboard calls `GET /api/devices` every 5 seconds; the API looks up the user's stations in MongoDB and the newest reading of each in DynamoDB.

### How a command reaches the right station

1. The owner presses a control on the dashboard; the page sends `POST /api/devices/PLANT-02/command` with the token in the `X-Auth` header.
2. The API checks the token (`middleware/auth.js`), checks that PLANT-02 belongs to this user (404 otherwise), validates the command (400 for anything malformed or out of range), rebuilds it from the checked fields, and `cloud/lib/iot.js` publishes it with `@aws-sdk/client-iot-data-plane` to `irrigation/PLANT-02/command` only. It answers 202 with `sentAt` (the publish time), or 502 if the AWS IoT publish fails.
3. The gateway is subscribed to `irrigation/+/command`. `onMqttMessage()` reads the station ID out of the topic, finds that station's BLE connection, and writes the command to that station's command characteristic only. A command for a station that isn't connected is dropped and logged, never sent to the other one.
4. The station applies the command and immediately sends a new reading with its new mode and output.
5. The dashboard shows "Sent — waiting for PLANT-02 to confirm…", changes nothing on the card, and polls every 2 s until a reading newer than `sentAt` shows the expected mode, output or settings. If none arrives within 20 s it says the station didn't confirm. The card always shows the state the station reports, not an assumed one.

## Repository layout

| Path | What it is |
|---|---|
| `station/station.ino` | Plant station firmware: sensors, automatic and manual control, safety, BLE service, command handling, telemetry |
| `station/config.h` | Per-station settings: `DEVICE_ID`, BLE UUIDs, pins, calibration, defaults |
| `gateway/gateway.ino` | Gateway firmware: BLE scanning and connections to two stations, MQTT/TLS to AWS IoT Core, command routing by device ID, reconnects |
| `gateway/config.h` | Gateway settings that are safe to commit: BLE UUIDs, Thing name, retry and scan times, `FAKE_READINGS` test switch (must be `0` for the demo) |
| `gateway/secrets.example.h` | Format of `gateway/secrets.h` (Wi-Fi, AWS endpoint, certificates). The real file is git-ignored |
| `cloud/app.js` | Express app: static pages, JSON and form bodies, `/api` routes, JSON error handler |
| `cloud/server.js` | Runs the app locally on port 3000 |
| `cloud/lambda.js` | Wraps the same app for AWS Lambda with serverless-http |
| `cloud/db.js` | Connects Mongoose to MongoDB Atlas |
| `cloud/middleware/auth.js` | Checks the JWT in the `X-Auth` header and sets `req.username`; 401 otherwise |
| `cloud/models/user.js`, `device.js`, `reading.js` | User and Device (MongoDB); Reading queries DynamoDB newest first |
| `cloud/routes/users.js` | Register and log in |
| `cloud/routes/devices.js` | Stations, readings, commands and settings |
| `cloud/routes/assistant.js` | AI device assistant: `POST /api/assistant` loads the user's station data, asks Claude, returns the answer (read-only) |
| `cloud/lib/iot.js` | Publishes one command to `irrigation/<id>/command` through AWS IoT (`IOT_ENDPOINT`) |
| `cloud/public/index.html`, `references.html` | Home page (application, sensors and outputs, automatic control, architecture, team) and references page (APIs, libraries, AI-tool use) |
| `cloud/public/register.html`, `login.html`, `dashboard.html`, `assistant.html` | Register, log in, dashboard and assistant pages |
| `cloud/public/js/api.js` | Token storage, authenticated requests, log out, nav on every page |
| `cloud/public/js/dashboard.js` | Station cards, polling, auto/manual and pump controls, settings form, command confirmation from reported state |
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
| `docs/milestone-video.md`, `docs/evan-deploy-setup.md`, `docs/peter-*.md` | Milestone video script, auto-deploy setup, hardware handoff notes |

## Setup

**Secrets never go into git.** `cloud/.env`, `gateway/secrets.h`, `gateway/certs/`, `build/`, keys and certificates are git-ignored. Check with `git ls-files` before making the submission archive.

### Hardware

TODO(hardware): wiring table per station (pins, resistors, MOSFET, flyback diode, capacitor, power rails) and a circuit diagram image in `docs/`.

| Signal | Station pin | Part |
|---|---|---|
| TODO(hardware) | TODO(hardware) | TODO(hardware) |

Keep the 3.3 V logic and 5 V pump rails separate (common ground only), and never run a pump dry.

### Station firmware (`station/`)

1. Arduino IDE 2. Board package: **Adafruit nRF52** (nice!nano v2, built as *Adafruit Feather nRF52840 Express*) or **Seeed nRF52 Boards 1.1.13** (Seeed XIAO nRF52840, not the mbed package). TODO(hardware): keep the one that is used.
2. Libraries: Adafruit Bluefruit (comes with the board package), ArduinoJson 7.4.3, and the Adafruit DHT sensor library if a DHT sensor is used.
3. In `station/config.h`, set `DEVICE_ID` (`PLANT-01` or `PLANT-02`; it is also the BLE name) and the pins, then upload.
4. Calibrate: note the raw sensor values in the Serial Monitor (115200 baud) and put them in `config.h`, then upload again.
5. Check with the **nRF Connect** phone app: connect to the station, turn on notifications for the telemetry characteristic, and see a JSON reading every 5 s. Disconnect afterwards; a station accepts one connection.

On macOS the Seeed package calls `python`, which doesn't exist; a `platform.local.txt` in the package folder points the UF2 step at `/usr/bin/python3` (see `docs/log.md`).

### Gateway firmware (`gateway/`)

1. Arduino IDE 2, board package **esp32 by Espressif 3.3.13**. Do not update to 4.x: NimBLE-Arduino doesn't compile with it. Board **ESP32S3 Dev Module**.
2. Tools menu: **Partition Scheme → Huge APP (3MB No OTA/1MB SPIFFS)**. If the Serial Monitor stays blank, **USB CDC On Boot → Enabled**. Use a data USB-C cable.
3. Libraries: NimBLE-Arduino 2.5.2, PubSubClient 2.8, ArduinoJson 7.4.3.
4. Copy `gateway/secrets.example.h` to `gateway/secrets.h` and fill it in: Wi-Fi name and password, AWS endpoint and the three certificates (`aws/apply-evan-output.sh` fills in the AWS part). Never commit `secrets.h`.
5. `FAKE_READINGS` in `gateway/config.h` must be `0` (1 only for testing AWS without a station).
6. The Serial Monitor (115200) prints a status line every 10 s: Wi-Fi, MQTT, and the connected stations.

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

Full parameters, responses and status codes: **[docs/api.md](docs/api.md)**. Protected routes need the token from `POST /api/auth` in the `X-Auth` header and answer 401 without it.

| Method | Path | Token | What it does |
|---|---|---|---|
| POST | `/api/users` | no | Create an account (password stored as a bcrypt hash) |
| POST | `/api/auth` | no | Log in; returns a token |
| GET | `/api/devices` | yes | The user's stations, each with its newest reading |
| POST | `/api/devices` | yes | Register a station (`PLANT-` and two digits) |
| GET | `/api/devices/:id/readings?limit=` | yes | A station's newest readings (owner only, up to 100) |
| POST | `/api/devices/:id/command` | yes | Send `{"cmd":"mode","mode":"auto"\|"manual"}`, `{"cmd":"pump","on":true,"sec":1–15}` (`sec` defaults to the saved `doseSec`) or `{"cmd":"pump","on":false}` to that station only (owner only). 202 with `sentAt`; 400 bad command; 404 not your station; 502 AWS IoT publish failed |
| PUT | `/api/devices/:id/settings` | yes | Save any of `soilMin` (0–100), `doseSec` (1–15), `tempMax` (0–60) in MongoDB and send them to the station. 200 with `published: true`, or `published: false` and a `warning` if the station couldn't be reached; 400 bad value |
| POST | `/api/assistant` | yes | Ask the AI assistant about your stations (read-only); see below |

## AI device assistant (extra credit)

The **Assistant** page (`assistant.html`) answers questions about the logged-in user's stations, such as "Has PLANT-02 been watered today?" or "Which plant is drier?".

- **LLM:** Claude, model `claude-opus-5-5`, through the Anthropic API (`@anthropic-ai/sdk`, low effort), called from `cloud/routes/assistant.js` on the server only; the key (`ANTHROPIC_API_KEY`) never reaches the browser.
- **How data is supplied:** for each question, `POST /api/assistant` first loads the user's stations and settings from MongoDB and each station's **last 20 readings** from DynamoDB (with ISO times), then puts them as one JSON block (`<station_data>…</station_data>`) in the user message, followed by the question. A fixed system prompt tells Claude to answer only from that data, to name the station by ID and name and quote its numbers, and to say plainly when the data can't answer the question. A station whose readings can't be loaded is sent with a `readingsError`, so Claude says its data is unavailable.
- **Read-only:** Claude gets no tools, so it can only produce text; the route only reads MongoDB and DynamoDB. Changes go through the normal authenticated dashboard controls.
- **Safety and errors:** the request uses the API's server-side refusal fallback (`fallbacks: "default"`); if the answer is still a refusal, the user gets a polite "can't answer that" message instead of an error.

| Request | Response |
|---|---|
| `POST /api/assistant` with `X-Auth` and `{"question": "…"}` (1–500 characters) | 200 `{"answer": "…", "devices": ["PLANT-01", "PLANT-02"], "model": "…"}` |
| Missing or too-long question | 400 `{"error": "Ask a question of 1 to 500 characters"}` |
| No or bad token | 401 |
| Claude API busy, overloaded, timed out, unreachable or rejected the request | 502 with a message the page shows |
| `ANTHROPIC_API_KEY` missing or not accepted | 503 `{"error": "The assistant is not configured"}` (or `…not configured correctly`) |

## Team

| Member | Contributions |
|---|---|
| Rafael | Station and gateway firmware, AWS scripts, API, website, AI assistant, documentation |
| Evan | AWS account owner: ran the AWS setup and auto-deploy scripts in CloudShell, AWS console views |
| Peter | Hardware: identified the nice!nano v2, built and debugged the milestone station (DHT sensor) |

Percentages per area are in the contribution table in [docs/report.md](docs/report.md).
