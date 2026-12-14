# Two-Room Smart Ventilation: final project report

ECE 413 Web Programming and the Internet of Things, Fall 2026 · Team: Rafael, Evan, Peter

Live website: <https://l2hp5u0wmg.execute-api.us-east-2.amazonaws.com> · Pitch video: TODO: pitch video link · Demo video: TODO: demo video link · Demo login: see the README.

> **Draft status:** the cloud, dashboard, pages and assistant sections describe the code on `final/integration` as re-scoped to ventilation; the node firmware and the hardware are still being finished. Every `TODO` must be filled in or removed before submission.

## 1. Overview

Two-Room Smart Ventilation keeps two rooms comfortable and dry without anyone watching a thermostat.
Each room has its own node that measures temperature and humidity every 5 seconds and turns its fan on by itself when the room gets too warm or too humid.
The owner logs in to a website to see each room's latest readings, mode and fan state, switch a room between automatic and manual control, turn a fan on or off, change each room's thresholds, and ask an AI assistant questions about the rooms.

```
nRF52840 room node ×2 ──BLE──▶ ESP32 gateway ──MQTT/TLS──▶ AWS IoT Core ──rule──▶ DynamoDB (Readings)
  (DHT11, fan, mode LED)  ▲          │  ▲                        │                       │
        └── BLE command write ───────┘  └ irrigation/<id>/command ┘                       ▼
browser ◀── pages + JSON ── Express app on Lambda + API Gateway ◀──────────────────────────┘
                                   ├── MongoDB Atlas (accounts, rooms, thresholds)
                                   ├── publishes commands to AWS IoT Core
                                   └── Claude API (AI assistant, read-only)
```

TODO: replace or supplement this with an architecture diagram image (`docs/img/architecture.png`).

**Names kept from the first version.** The project began as a smart irrigation system, and the application changed to two-room ventilation on Dec 13. By then the AWS side was live in Evan's account, and only Evan can change it. So the names that are built into it stayed as they were: the device IDs `PLANT-01` and `PLANT-02` (which are also the nodes' BLE names), the MQTT topics `irrigation/<id>/telemetry` and `irrigation/<id>/command`, the AWS resource names (`irrigation-gateway`, `irrigation_telemetry`, `irrigation-app`, `irrigation-api`) and the repository name. They are only identifiers; nothing in the system depends on what they mean. Each room gets its readable name ("Room 1", "Room 2") from the `name` field stored with its device in MongoDB, and the website shows that name.

## 2. Implementation

### 2.1 Room nodes

Each node runs `station/station.ino`, configured by `station/config.h`. Both rooms run the same sketch and circuit; only `DEVICE_ID` differs (`PLANT-01` for Room 1, `PLANT-02` for Room 2). The ID is the node's BLE name and the `id` field in every reading, so each message identifies its node.

| | Room 1 (`PLANT-01`) | Room 2 (`PLANT-02`) |
|---|---|---|
| Board | nice!nano v2 (nRF52840), built as Adafruit Feather nRF52840 Express | TODO(second-node) |
| Sensor | DHT11: temperature (°C) and relative humidity (%) | DHT11 (TODO(second-node): confirm) |
| Output 1 | Fan output on pin 11: a red LED stands in for the fan by default; a real 5 V fan can go on the same pin through a PN2222 driver (TODO(fan): which one is built) | same |
| Output 2 | Mode LED, lit while the node is in manual mode | same |

**Control logic.** `loop()` never blocks (no `delay()`); timers are `millis()` comparisons. Each pass calls `serviceCommand()`, `sampleIfDue()` and `reportIfChanged()`.

- *Reading* (`sampleIfDue()` every `SAMPLE_MS` = 5 s → `readDht()`): the DHT11 is powered from the nice!nano's switched VCC pad (pin 25 driven on). A reading counts only if it is real: the nRF52 cores compile with `-ffast-math`, so `isnan()` is always false and `isBadFloat()` checks the bit pattern instead; all-zero results of a failed read and values outside the sensor's range are rejected too. After a failed read, `temp` and `hum` are reported as `null`.
- *Automatic mode* (`autoControl()`): the fan turns **on** when `temp ≥ tempMax` **or** `hum ≥ humMax`, and turns **off** only when `temp ≤ tempMax − TEMP_HYST` (1 °C) **and** `hum ≤ humMax − HUM_HYST` (5 %). Between those bands it keeps its state. This hysteresis stops the fan from switching on and off every reading when a value hovers at the threshold. Without a good reading the fan goes off (fail safe: never act on missing data). Defaults: `tempMax` 26 °C, `humMax` 60 %.
- *Fan and mode outputs:* `setFan()` drives the fan pin and remembers the state; `setMode()` changes the mode and lights the mode LED in manual. Every change triggers an immediate report.
- *Manual mode:* the fan stays as the last command set it (no timer). A `fan` command switches the node to manual by itself; `{"cmd":"mode","mode":"manual"}` keeps the fan's current state.
- *Back to auto:* `{"cmd":"mode","mode":"auto"}` returns control to the sensors, and `setMode()` re-applies the rule at once instead of waiting for the next reading.
- *Commands:* the Bluefruit write callback `onCommand()` runs in the BLE task, so it only copies the JSON into a buffer and raises a flag; `serviceCommand()` in `loop()` passes it to `handleCommand()`, which parses it and acts only if every field is valid (a command with a missing or out-of-range field is ignored as a whole and the reason printed on the Serial Monitor). This is the same hand-off pattern as the gateway's BLE → MQTT queue.
- *Settings* (`applySettings()`): `{"cmd":"settings","tempMax":…,"humMax":…}`, either or both, `tempMax` 0–50 °C and `humMax` 0–100 %. The thresholds are kept in RAM only: after a power cycle the node starts again with the defaults from `config.h`, while the website still shows the values saved in MongoDB until they are sent again.
- *Reporting* (`sendTelemetry()`): a full reading every 5 s, and `reportIfChanged()` sends one right after any change (fan, mode, thresholds), at most every `MIN_GAP_MS` (150 ms), so the website can confirm a command within about a second. `onConnect()` sends a reading as soon as the gateway connects.

Telemetry format (`docs/interfaces.md`):

```json
{"id":"PLANT-01","temp":24.0,"hum":48.0,"mode":"auto","fan":0,"tempMax":26.0,"humMax":60}
```

Commands: `{"cmd":"mode","mode":"auto"}`, `{"cmd":"mode","mode":"manual"}`, `{"cmd":"fan","on":true}`, `{"cmd":"fan","on":false}`, `{"cmd":"settings","tempMax":26,"humMax":60}`.

### 2.2 Circuits

Arduino pin numbers with the board set to Feather nRF52840 Express:

| Signal | nice!nano label | Arduino pin | Part / value |
|---|---|---|---|
| DHT11 data | 008 | 12 | DHT11 data |
| Switched VCC | P0.13 (internal) | 25 | Driven on to power the DHT11 from the VCC pin |
| Fan output (`FAN_PIN`) | 006 | 11 | Default: red LED → 330 Ω → GND, standing in for the fan |
| Mode LED (`MODE_LED_PIN`) | 011 | 23 | LED → 220–330 Ω → GND, lit in manual. TODO: confirm pad 011 is free on the board; if not, pad 024 = pin 1 |

**Real 5 V fan (optional, same pin 11):** pin → 1 kΩ → PN2222 base, 10 kΩ from base to GND (keeps the fan off while booting), emitter → GND, collector → fan −, fan + → a separate 5 V rail from a breadboard power module, 1N4007 across the fan with the stripe to +5 V, and the module's GND joined to the board's GND. TODO(fan): say which was built (LED or real fan).

The DHT11 gets 3.3 V only, and the 3.3 V logic rail and any 5 V fan rail share only ground; a fan never connects straight to a pin. Full step-by-step wiring: `station/WIRING.md`. TODO: circuit diagram image in `docs/img/`. TODO(second-node): Room 2's pins if its board differs.

### 2.3 Gateway and BLE

The gateway is a classic ESP32 DevKit (board "ESP32 Dev Module") running `gateway/gateway.ino` (esp32 core 3.3.13, NimBLE-Arduino 2.5.2, PubSubClient 2.8, ArduinoJson 7.4.3). Its code didn't need to change for ventilation, because it forwards readings unchanged and routes commands by topic, whatever their fields.

- **BLE interface** (agreed in `docs/interfaces.md`): one service `b04ee475-…bb47` with a telemetry characteristic (notify + read) and a command characteristic (write). MTU 247, so a ~100-byte JSON reading fits in one notification.
- **Discovery and connection:** the gateway actively scans for advertisers that offer our service UUID and whose name starts with `PLANT-`, and connects to up to two (`MAX_STATIONS`). Each connection is a slot holding the ID, the BLE client and the command characteristic. When a node disconnects, its slot is freed and scanning restarts, so it reconnects on its own.
- **Telemetry path:** the BLE notification callback runs on the NimBLE task, so it only copies the JSON into a FreeRTOS queue. `loop()` takes readings out of the queue, parses the JSON, checks that `id` contains only letters, digits and `-` (it becomes part of an MQTT topic), and publishes it unchanged to `irrigation/<id>/telemetry`.
- **Command routing:** the gateway subscribes to `irrigation/+/command`. `onMqttMessage()` extracts the ID from the topic, finds the connected node with exactly that ID, and writes the payload to that node's command characteristic only. If that node isn't connected, the command is dropped and logged; it is never sent to the other node.
- **Reconnects:** `ensureWiFi()` and `ensureMqtt()` retry every 5 s without blocking `loop()`, and `ensureMqtt()` resubscribes to the command topic after every reconnect. A status line every 10 s shows Wi-Fi, MQTT and the connected nodes.

### 2.4 AWS

All AWS resources are in one account in us-east-2, created by `aws/evan-aws.sh` (safe to re-run).

- **AWS IoT Core:** Thing `irrigation-gateway` with an X.509 certificate and the policy `irrigation-gateway-policy`, whose client ARN must match the gateway's MQTT client ID. The gateway connects with MQTT over TLS on port 8883 using the Amazon root CA, its certificate and its private key (which never leaves the team laptop).
- **IoT rule** `irrigation_telemetry`: `SELECT *, topic(2) AS deviceId, timestamp() AS ts FROM 'irrigation/+/telemetry'` writes every message to DynamoDB. Because it selects `*`, the ventilation fields (`temp`, `hum`, `fan`, `tempMax`, `humMax`) needed no AWS change. Rule errors go to the CloudWatch log group `/irrigation/iot-errors`.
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
| POST | `/api/devices/:id/command` | yes | Mode or fan command to one room |
| PUT | `/api/devices/:id/settings` | yes | Save and send `tempMax`, `humMax` |
| POST | `/api/assistant` | yes | AI assistant (read-only) |

- **Command endpoint** (`POST /api/devices/:id/command`, `cloud/routes/devices.js`): checks the device ID format and that the room belongs to the logged-in user (404 `Station not found` otherwise), then validates the body strictly. It accepts exactly `{"cmd":"mode","mode":"auto"|"manual"}` or `{"cmd":"fan","on":true|false}`; anything else gets a 400 with a specific message, for example `cmd must be "mode" or "fan"`, `on must be true or false`, `A fan command has only cmd and on`, `There is no pump: …` for the old pump command, or `Change settings with PUT /api/devices/:id/settings`. The node switches itself to manual on a fan command; the API sends only the fan command. The API rebuilds the command from the checked fields, so nothing else is forwarded, and `cloud/lib/iot.js` publishes it with `@aws-sdk/client-iot-data-plane` to `irrigation/<id>/command` using `IOT_ENDPOINT`. It answers **202 Accepted** with `{deviceId, command, topic, sentAt}`, because the node hasn't confirmed yet, or **502** when the AWS IoT publish fails.
- **Settings endpoint** (`PUT /api/devices/:id/settings`): accepts at least one of `tempMax` (0–50 °C) and `humMax` (0–100 %), as JSON numbers (decimals allowed) and nothing else (400 otherwise, for example `Send at least one of tempMax, humMax`, `Unknown setting: soilMin. Allowed: tempMax, humMax`, `tempMax must be a number from 0 to 50 (°C)`, `humMax must be a number from 0 to 100 (%)`), saves them on the room's MongoDB document first, then publishes `{"cmd":"settings", …}` with only the given fields. It answers 200 with `published: true`, or 200 with `published: false` and a `warning` when the thresholds were saved but AWS IoT refused the publish, so the dashboard can tell the user to save again once the room is online.

### 2.6 Accounts and authentication

- `POST /api/users` stores the username and a bcryptjs hash of the password (10 salt rounds) in MongoDB; the password itself is never stored.
- `POST /api/auth` compares the password with the hash and returns a token made with `jwt-simple`, signed with `JWT_SECRET`.
- The browser keeps the token in `localStorage` and sends it in the `X-Auth` header. `cloud/middleware/auth.js` decodes it on every protected route and sets `req.username`, or answers 401 (`Missing X-Auth header` / `Invalid JWT`). Logging out deletes the token.
- Registering rooms, reading their data, sending commands, changing thresholds and using the assistant all require the token, and every room route also checks that the device's `owner` is `req.username`, so a user can only see and control their own rooms. Device IDs are unique across all users.

### 2.7 Website

Pages in `cloud/public/`, all with the same navigation bar and mobile-first responsive styles (`css/style.css`, `pages.css`, `assistant.css`):

- **Home:** the application, the sensor and outputs in each room, what is controlled automatically, how the nodes, gateway, AWS and website connect, and each team member's contributions.
- **References:** APIs, libraries and external code with links, and how AI tools were used.
- **Register / Log in:** client-side validation (username 3+ letters, digits or `_`; password 8+ characters; matching confirmation) before calling the API.
- **Dashboard** (`dashboard.html`, `js/dashboard.js`): one card per room with temperature, humidity, mode, fan state, thresholds and last update time ("Offline?" when the newest reading is more than 30 s old); an auto/manual switch, fan on and off buttons, a back-to-auto button, and a threshold form with the same limits as the API. The live part of each card is rebuilt on every poll, while the controls are built once so polling never wipes what the user is typing. Clear messages when data can't be loaded, when a command can't be sent (for example a 502), when thresholds were saved but not delivered, and when a room doesn't confirm a command.
- **Assistant:** a chat box for questions about the user's rooms (section 2.9).

### 2.8 How data reaches the dashboard, and how a command reaches the right node

**Data:** node reads the DHT11 → JSON BLE notification → gateway queue → MQTT publish to `irrigation/<id>/telemetry` over TLS → IoT rule adds `deviceId` and `ts` → DynamoDB `Readings` → dashboard polls `GET /api/devices` every 5 s → API reads the user's rooms from MongoDB and each one's newest item from DynamoDB → card updates.

**Command (example: turn Room 1's fan off):**

1. The dashboard sends `POST /api/devices/PLANT-01/command` with `{"cmd":"fan","on":false}` and the `X-Auth` token.
2. The auth middleware identifies the user; the route checks that PLANT-01 is theirs and that the command is valid.
3. The API publishes to `irrigation/PLANT-01/command` and answers 202 with `sentAt`.
4. The gateway, subscribed to `irrigation/+/command`, reads `PLANT-01` from the topic and writes the payload to PLANT-01's command characteristic only. Room 2's node never receives it.
5. Room 1's node switches to manual, turns its fan off, and immediately sends a reading with `"mode":"manual","fan":0`.
6. The dashboard shows the command as sent and waiting for the room, disables that card's buttons, and changes nothing in the displayed state. It polls every 2 s until a reading with a `ts` later than `sentAt` shows the expected mode and fan state; only then does it report the command as done. If no such reading arrives within 20 s, it says the room didn't confirm, instead of showing an assumed state.

### 2.9 AI device assistant (extra credit)

- **LLM:** Claude, model `claude-opus-5-5` with low effort, through the Anthropic API (`@anthropic-ai/sdk`), called only from the server (`cloud/routes/assistant.js`) with `ANTHROPIC_API_KEY`. The page (`assistant.html`, `js/assistant.js`) only sends the question.
- **How data is supplied:** for every question, `POST /api/assistant` (logged-in users only) first loads the user's rooms (device ID, name, thresholds) from MongoDB and each room's **last 20 readings** from DynamoDB, converted to ISO times. This context, with the current server time, goes to Claude as one JSON block inside `<station_data>` tags in the user message, followed by the question. A fixed system prompt tells Claude to answer only from that JSON, to name the room and quote its actual numbers and times, to say plainly when the data doesn't support an answer, to report a room with a `readingsError` as unavailable, and to point the user to the dashboard for any change. Twenty readings cover about the last 100 seconds, so a question about last month's temperature is one the data can't answer, and the assistant says so.
- **Read-only:** Claude is given no tools, so it can only return text, and the route only reads MongoDB and DynamoDB; every change to a room still goes through the authenticated command and settings endpoints.
- **Refusals and errors:** the request enables the API's server-side refusal fallback (`fallbacks: "default"`), and if the final answer is still a refusal the user gets a polite "can't answer that" message. A question that is empty or over 500 characters gets 400; no token gets 401; Claude API failures (rate limit, overload, timeout, connection, rejected request) get 502 with a readable message; a missing or rejected API key gets 503. The SDK timeout (25 s) stays under API Gateway's 30 s limit.

## 3. File descriptions

| File | Description |
|---|---|
| `station/station.ino` | Node firmware: DHT11 reading with failed-read rejection, automatic fan control with hysteresis, manual mode, back to auto, BLE service, command parsing, telemetry every 5 s and after every change |
| `station/config.h` | Per-node settings: `DEVICE_ID`, BLE UUIDs, pins (with the real-fan driver wiring in comments), sample interval, default thresholds and hysteresis |
| `station/WIRING.md` | Step-by-step wiring for both room nodes, safety rules, optional real 5 V fan driver |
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
| `cloud/routes/assistant.js` | AI assistant endpoint: gathers the user's room data, asks Claude, returns the answer (read-only) |
| `cloud/public/index.html` | Home page: application, sensor and outputs, automatic control, architecture, team contributions |
| `cloud/public/references.html` | References: APIs, libraries, external code, how AI tools were used |
| `cloud/public/register.html`, `login.html` | Register and log in forms |
| `cloud/public/dashboard.html` | Dashboard page (cards are built by `js/dashboard.js`) |
| `cloud/public/assistant.html` | AI assistant chat page |
| `cloud/public/js/api.js` | Token storage, authenticated requests, log out, nav on every page |
| `cloud/public/js/dashboard.js` | Room cards, polling, controls, command confirmation from reported state, threshold form |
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
| `docs/interfaces.md` | BLE UUIDs, JSON formats, MQTT topics |
| `docs/api.md` | API documentation |
| `docs/log.md` | Build log: problems and fixes |
| `docs/demo-video.md`, `docs/pitch-video.md` | Video scripts |
| `docs/milestone-video.md`, `docs/evan-deploy-setup.md`, `docs/peter-hardware-context.md`, `docs/peter-board-tasks.md` | Milestone video script, auto-deploy setup and hardware handoff notes from the irrigation phase |

The table matches the merged tree (`final/integration`).

## 4. Results

Each item below needs a screenshot, a photo or a short recording, saved in `docs/img/` and embedded here with a one-sentence caption. TODO: capture all of them.

| # | Evidence needed | Shows |
|---|---|---|
| R1 | TODO: photo of both room nodes, wired, with the gateway | Hardware for both nodes |
| R2 | TODO: Serial Monitor of each node printing temperature and humidity every 5 s | Both nodes read sensors periodically |
| R3 | TODO: gateway Serial Monitor with `stations=2 PLANT-01 PLANT-02` and publishes from both | BLE from both nodes to the gateway |
| R4 | TODO: AWS IoT MQTT test client subscribed to `irrigation/#` with telemetry from both rooms and a command | Telemetry and commands through AWS IoT Core |
| R5 | TODO: DynamoDB `Readings` items for PLANT-01 and for PLANT-02 | Records stored per device |
| R6 | TODO: dashboard with both room cards updating (desktop) | Both nodes shown separately with reported state |
| R7 | TODO: dashboard on a phone and a tablet width | Responsive design |
| R8 | TODO: automatic control: warming or breathing on Room 1's sensor turns only Room 1's fan on, and it turns off again after cooling (video + both cards) | Automatic control, per room |
| R9 | TODO: Room 2's threshold lowered from the dashboard; its fan turns on and the card shows the new threshold reported by the node | Settings, automatic control |
| R10 | TODO: Room 1 to manual, fan off: card shows waiting, then the reported state; back to auto restores the sensor decision; Room 2 unchanged throughout | Manual control, back to auto, device-specific commands, reported state |
| R11 | TODO: `GET /api/devices` without a token → 401 | Protected actions need authentication |
| R12 | TODO: error message when a command can't be sent or data can't be loaded | Error feedback |
| R13 | TODO: reconnect tests: a node unplugged and plugged back, Wi-Fi off and on, gateway reset; each recovers without touching the nodes (gateway log + DynamoDB timestamps) | Reconnects |
| R14 | TODO: assistant answering which room is warmer, whether Room 2's fan is running and why, and saying it can't answer last month's temperature | AI assistant |
| R15 | TODO: home and references pages | Project pages |

TODO: a short table of recorded readings (time, room, temp, hum, mode, fan) exported from DynamoDB for a period that includes one automatic fan cycle per room.

## 5. Lessons learned

1. Pinning toolchain versions matters as much as the code, because the ESP32 core 4.0.0 update broke NimBLE-Arduino and only staying on 3.3.13 kept the gateway compiling.
2. Agreeing on the interfaces first (BLE UUIDs, JSON fields and MQTT topics in `docs/interfaces.md`) let the nodes, gateway, AWS and website be built separately and still fit together, and because the gateway and the IoT rule pass every field through, new sensor fields never needed an AWS change.
3. Sensor values should always be validated before they are reported, because a failed DHT read showed up as a believable 0.0 °C until we checked for NaN bits and all-zero reads.
4. It pays to identify hardware precisely before uploading, since the board we thought was a XIAO turned out to be a nice!nano v2 with a different SoftDevice and needed a different board setting.
5. Working in an AWS account we did not control taught us to write the cloud setup as one re-runnable script that checks permissions first and returns only non-secret output, which was easier to repeat than clicking through the console.
6. Least-privilege roles are practical: the Lambda can only query one table and publish to command topics, and the GitHub deploy role can only update one function's code, so no long-lived AWS keys were ever stored in the repository or in GitHub.
7. Callbacks in embedded networking code must stay short; handing BLE notifications to `loop()` through a queue instead of publishing from the callback keeps the BLE and MQTT stacks from interfering with each other.
8. Identifiers that are baked into live infrastructure should be neutral, because when the application changed, names such as `PLANT-01` and `irrigation/…` had to stay and be explained rather than renamed.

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

TODO: add real challenges from the final testing (two nodes at once, commands end to end, reconnect tests, fan wiring) once they are logged in `docs/log.md`.

## 7. Contributions

Percentages are not agreed yet. Each column must total 100 %.

| Member | Hardware | Firmware | Cloud backend | Web app | Documentation | Demos |
|---|---|---|---|---|---|---|
| Rafael | TODO | TODO | TODO | TODO | TODO | TODO |
| Evan | TODO | TODO | TODO | TODO | TODO | TODO |
| Peter | TODO | TODO | TODO | TODO | TODO | TODO |
| **Total** | 100 % | 100 % | 100 % | 100 % | 100 % | 100 % |

## 8. References

**Course material**
- zyBooks, *ECE 413/513 Web Programming and the Internet of Things*, Fall 2026 (HTML, CSS, JavaScript, Express, MongoDB/Mongoose, token authentication, responsive design).

**Hardware and firmware**
- Adafruit nRF52 Arduino core and Bluefruit library: <https://github.com/adafruit/Adafruit_nRF52_Arduino>
- nice!nano documentation: <https://nicekeyboards.com/docs/nice-nano/>
- Adafruit DHT sensor library: <https://github.com/adafruit/DHT-sensor-library>
- Arduino core for the ESP32 (Espressif): <https://github.com/espressif/arduino-esp32>
- NimBLE-Arduino: <https://github.com/h2zero/NimBLE-Arduino>
- PubSubClient: <https://github.com/knolleary/pubsubclient>
- ArduinoJson: <https://arduinojson.org/>
- nRF Connect for Mobile (Nordic Semiconductor), used to test node BLE
- TODO(fan): datasheet or product page for the fan and its transistor/MOSFET, if a real fan is used. TODO(second-node): Room 2's board documentation if it differs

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
