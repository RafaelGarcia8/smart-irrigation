# Smart Irrigation: final project report

ECE 413 Web Programming and the Internet of Things, Fall 2026 · Team: Rafael, Evan, Peter

Live website: <https://l2hp5u0wmg.execute-api.us-east-2.amazonaws.com> · Pitch video: TODO: pitch video link · Demo video: TODO: demo video link · Demo login: see the README.

> **Draft status:** the cloud, dashboard, pages and assistant sections match the merged code (`final/integration`); the station v2 firmware and the hardware are still to come. Every `TODO` must be filled in or removed before submission.

## 1. Overview

Smart Irrigation keeps two potted plants watered without the owner thinking about it.
Each plant has its own station (`PLANT-01`, `PLANT-02`) that reads its sensors every 5 seconds and waters the plant by itself when the soil gets dry.
The owner logs in to a website to see each plant's latest readings, mode and output, switch a station between automatic and manual control, water a plant on demand, change its automatic settings, and ask an AI assistant questions about the plants.

```
nRF52840 station ×2 ──BLE──▶ ESP32-S3 gateway ──MQTT/TLS──▶ AWS IoT Core ──rule──▶ DynamoDB (Readings)
       ▲                            │  ▲                          │                       │
       └──── BLE command write ─────┘  └── irrigation/<id>/command ┘                       ▼
browser ◀── pages + JSON ── Express app on Lambda + API Gateway ◀──────────────────────────┘
                                   ├── MongoDB Atlas (accounts, stations, settings)
                                   ├── publishes commands to AWS IoT Core
                                   └── Claude API (AI assistant, read-only)
```

TODO: replace or supplement this with an architecture diagram image (`docs/img/architecture.png`).

## 2. Implementation

### 2.1 Sensor nodes (plant stations)

Each station is an nRF52840 board running `station/station.ino`, configured by `station/config.h`.
`DEVICE_ID` in `config.h` is the station's unique ID (`PLANT-01` or `PLANT-02`); it is also the BLE name the station advertises and the `id` field in every reading, so each message identifies its node.

**Hardware per station:** TODO(hardware): board, sensors (model, interface, supply), outputs (pump, LEDs or actuator), driver circuit and power. Fill in once the final inventory is confirmed.

| | PLANT-01 | PLANT-02 |
|---|---|---|
| Board | TODO(hardware) | TODO(hardware) |
| Sensor 1 | TODO(hardware) | TODO(hardware) |
| Sensor 2 | TODO(hardware) | TODO(hardware) |
| Output(s) | TODO(hardware) | TODO(hardware) |
| Power | TODO(hardware) | TODO(hardware) |

**Control logic.** The station's `loop()` never blocks (no `delay()`); every timer is a `millis()` comparison, so BLE commands are handled within one loop pass.

- *Automatic mode:* a small state machine. **Watching** (pump off) → **Dosing** when the soil moisture is below `soilMin` and the water level is above 10 %: the pump runs for `doseSec` seconds → **Soaking**: pump off for 2 minutes so the water spreads through the soil before the next reading counts → back to **Watching**.
- *Manual mode:* the pump stays off until a `pump` command runs it for `sec` seconds (1–15). A `pump` command switches the station to manual; `{"cmd":"mode","mode":"auto"}` gives control back to the sensors ("back to auto").
- *Safety, enforced in firmware in both modes:* the pump turns off and the red LED turns on when the water is at or below 10 % or the level sensor gives no echo; a pump run never exceeds 15 s; `doseSec` is clamped to 1–15 and `soilMin` to 0–100 whatever the command says.
- *Outputs:* blue LED on while pumping, red LED on when the water is low.
- *Reporting:* a full reading every 5 s and immediately after any change (pump, mode, settings), so the website can confirm a command within about a second.
- *Temperature variant:* if a station keeps the DHT temperature/humidity sensor from the milestone, it uses the same modes and commands with `tempMax` as the setting and the LED/actuator as the output (on when hotter than `tempMax`). TODO(hardware): keep only the variant that was built, and match this section to the station v2 firmware once it is written.

Telemetry format (`docs/interfaces.md`):

```json
{"id":"PLANT-01","soil":41,"water":72,"mode":"auto","pump":0,"soilMin":35,"doseSec":5}
```

### 2.2 Circuits

TODO(hardware): circuit diagram for one station (image in `docs/img/`) and a pin table: sensor pins, MOSFET gate resistor and pull-down, flyback diode across the pump, bulk capacitor on the pump supply, LED resistors, 3.3 V logic rail and 5 V pump rail with a common ground.

| Signal | Pin | Part / value |
|---|---|---|
| TODO(hardware) | TODO(hardware) | TODO(hardware) |

### 2.3 Gateway and BLE

The gateway is an ESP32-S3 DevKitC-1 running `gateway/gateway.ino` (esp32 core 3.3.13, NimBLE-Arduino 2.5.2, PubSubClient 2.8, ArduinoJson 7.4.3).

- **BLE interface** (agreed in `docs/interfaces.md`): one service `b04ee475-…bb47` with a telemetry characteristic (notify + read) and a command characteristic (write). MTU 247, so a ~100-byte JSON reading fits in one notification.
- **Discovery and connection:** the gateway actively scans for advertisers that offer our service UUID and whose name starts with `PLANT-`, and connects to up to two (`MAX_STATIONS`). Each connection is a `Station` slot holding the ID, the BLE client and the command characteristic. When a station disconnects, its slot is freed and scanning restarts, so it reconnects on its own.
- **Telemetry path:** the BLE notification callback runs on the NimBLE task, so it only copies the JSON into a FreeRTOS queue. `loop()` takes readings out of the queue, parses the JSON, checks that `id` contains only letters, digits and `-` (it becomes part of an MQTT topic), and publishes it unchanged to `irrigation/<id>/telemetry`.
- **Command routing:** the gateway subscribes to `irrigation/+/command`. `onMqttMessage()` extracts the ID from the topic, finds the connected station with exactly that ID, and writes the payload to that station's command characteristic only. If that station isn't connected, the command is dropped and logged; it is never sent to another station.
- **Reconnects:** `ensureWiFi()` and `ensureMqtt()` retry every 5 s without blocking `loop()`, and `ensureMqtt()` resubscribes to the command topic after every reconnect. A status line every 10 s shows Wi-Fi, MQTT and the connected stations.

### 2.4 AWS

All AWS resources are in one account in us-east-2, created by `aws/evan-aws.sh` (safe to re-run).

- **AWS IoT Core:** Thing `irrigation-gateway` with an X.509 certificate and the policy `irrigation-gateway-policy`, whose client ARN must match the gateway's MQTT client ID. The gateway connects with MQTT over TLS on port 8883 using the Amazon root CA, its certificate and its private key (which never leaves the team laptop).
- **IoT rule** `irrigation_telemetry`: `SELECT *, topic(2) AS deviceId, timestamp() AS ts FROM 'irrigation/+/telemetry'` writes every message to DynamoDB. Because it selects `*`, new fields need no AWS change. Rule errors go to the CloudWatch log group `/irrigation/iot-errors`.
- **DynamoDB** table `Readings`: partition key `deviceId` (taken from the topic, so every record identifies its node), sort key `ts` (ms). The newest reading of a station is one `Query` with `ScanIndexForward: false`.
- **Lambda + API Gateway:** the Express app runs in Lambda `irrigation-app` through `serverless-http`, behind the HTTP API `irrigation-api` (HTTPS). Its role allows `dynamodb:Query`/`GetItem` on `Readings`, `iot:Publish` on `irrigation/*/command` and `iot:DescribeEndpoint`, nothing more.
- **Deployment:** `.github/workflows/deploy.yml` deploys `cloud/` on every push to `main` that changes it, signing in through GitHub OIDC as a role that can only update that function's code; no AWS keys are stored in GitHub. After the upload it checks that the home page answers 200 and `/api/devices` answers 401.

### 2.5 Backend APIs

The Express 5 app (`cloud/app.js`) serves the static pages and a JSON API under `/api`; every error comes back as `{"error": "..."}`. Full documentation: `docs/api.md`.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/users` | no | Register |
| POST | `/api/auth` | no | Log in, returns a token |
| GET | `/api/devices` | yes | The user's stations with their newest readings |
| POST | `/api/devices` | yes | Register a station |
| GET | `/api/devices/:id/readings` | yes | A station's recent readings |
| POST | `/api/devices/:id/command` | yes | Send a mode or pump command to one station |
| PUT | `/api/devices/:id/settings` | yes | Save and send `soilMin`, `doseSec`, `tempMax` |
| POST | `/api/assistant` | yes | AI assistant (read-only) |

- **Command endpoint** (`POST /api/devices/:id/command`, in `cloud/routes/devices.js`): checks the station ID format and that the station belongs to the logged-in user (404 `Station not found` otherwise), then validates the body strictly. It accepts exactly `{"cmd":"mode","mode":"auto"|"manual"}`, `{"cmd":"pump","on":true,"sec":1–15}` (whole seconds; if `sec` is left out the saved `doseSec` is used) or `{"cmd":"pump","on":false}`; unknown fields, wrong types, out-of-range seconds and `"cmd":"settings"` get a 400 with a specific message (for example `sec must be a whole number of seconds from 1 to 15`). The API then rebuilds the command from the checked fields, so nothing else is forwarded, and `cloud/lib/iot.js` publishes it with `@aws-sdk/client-iot-data-plane` to `irrigation/<id>/command` using `IOT_ENDPOINT`. It answers **202 Accepted** with `{deviceId, command, topic, sentAt}`, because the station hasn't confirmed yet, or **502** `Could not reach the station's gateway (AWS IoT publish failed)`.
- **Settings endpoint** (`PUT /api/devices/:id/settings`): accepts at least one of `soilMin` (whole number 0–100), `doseSec` (whole number 1–15) and `tempMax` (number 0–60), as JSON numbers and nothing else (400 otherwise), saves them on the station's MongoDB document first, then publishes `{"cmd":"settings", …}` with only the given fields. It answers 200 with `published: true`, or 200 with `published: false` and a `warning` when the settings were saved but AWS IoT refused the publish, so the dashboard can tell the user to save again once the station is online.

### 2.6 Accounts and authentication

- `POST /api/users` stores the username and a bcryptjs hash of the password (10 salt rounds) in MongoDB; the password itself is never stored.
- `POST /api/auth` compares the password with the hash and returns a token made with `jwt-simple`, signed with `JWT_SECRET`.
- The browser keeps the token in `localStorage` and sends it in the `X-Auth` header. `cloud/middleware/auth.js` decodes it on every protected route and sets `req.username`, or answers 401 (`Missing X-Auth header` / `Invalid JWT`). Logging out deletes the token.
- Registering stations, reading their data, sending commands, changing settings and using the assistant all require the token, and every station route also checks that the station's `owner` is `req.username`, so a user can only see and control their own stations. Station IDs are unique across all users.

### 2.7 Website

Pages in `cloud/public/`, all with the same navigation bar and a mobile-first responsive stylesheet (`css/style.css`):

- **Home:** the application, the sensors and outputs, what is controlled automatically, how the stations, gateway, AWS and website connect, and each team member's contributions.
- **References:** APIs, libraries and external code with links, and how AI tools were used.
- **Register / Log in:** client-side validation (username 3+ letters, digits or `_`; password 8+ characters; matching confirmation) before calling the API.
- **Dashboard** (`dashboard.html`, `js/dashboard.js`): one card per station with its latest readings, mode, output state, settings and last update time ("Offline?" when the newest reading is more than 30 s old); an auto/manual switch, run (1–15 s) and stop buttons for the pump (the LED on a temperature station), a back-to-auto button, and a settings form with the same limits as the API. The live part of each card is rebuilt on every poll, while the controls are built once so polling never wipes what the user is typing. Clear messages when data can't be loaded, when a command can't be sent (for example a 502), when settings were saved but not delivered, and when a station doesn't confirm a command.
- **Assistant:** a chat box for questions about the user's stations (section 2.9).

### 2.8 How data reaches the dashboard, and how a command reaches the right node

**Data:** station reads sensors → JSON BLE notification → gateway queue → MQTT publish to `irrigation/<id>/telemetry` over TLS → IoT rule adds `deviceId` and `ts` → DynamoDB `Readings` → dashboard polls `GET /api/devices` every 5 s → API reads the user's stations from MongoDB and each one's newest item from DynamoDB → card updates.

**Command (example: run PLANT-02's pump for 5 s):**

1. The dashboard sends `POST /api/devices/PLANT-02/command` with `{"cmd":"pump","on":true,"sec":5}` and the `X-Auth` token.
2. The auth middleware identifies the user; the route checks that PLANT-02 is theirs and that the command is valid.
3. The API publishes to `irrigation/PLANT-02/command` and answers 202.
4. The gateway, subscribed to `irrigation/+/command`, reads `PLANT-02` from the topic and writes the payload to PLANT-02's command characteristic only. PLANT-01 never receives it.
5. PLANT-02 switches to manual, runs the pump for 5 s (capped at 15 s), and sends a reading immediately with `"mode":"manual","pump":1`, and another when the pump stops.
6. The dashboard shows "Sent — waiting for PLANT-02 to confirm…", disables that card's buttons, and changes nothing in the displayed state. It polls every 2 s (instead of 5 s) until a reading with a `ts` later than the API's `sentAt` shows the expected mode, output or settings; only then does it report the command as done. If no such reading arrives within 20 s, it says the station didn't confirm, instead of showing an assumed state.

### 2.9 AI device assistant (extra credit)

- **LLM:** Claude, model `claude-opus-5-5` with low effort, through the Anthropic API (`@anthropic-ai/sdk`), called only from the server (`cloud/routes/assistant.js`) with `ANTHROPIC_API_KEY`. The page (`assistant.html`, `js/assistant.js`) only sends the question.
- **How data is supplied:** for every question, `POST /api/assistant` (logged-in users only) first loads the user's stations (ID, name, `soilMin`, `doseSec`, `tempMax`) from MongoDB and each station's **last 20 readings** from DynamoDB, converted to ISO times. This context, with the current server time, goes to Claude as one JSON block inside `<station_data>` tags in the user message, followed by the question. A fixed system prompt tells Claude to answer only from that JSON, to name the station by ID and name and quote its actual numbers and times, to say plainly when the data doesn't support an answer, to report a station with a `readingsError` as unavailable, and to point the user to the dashboard for any change.
- **Read-only:** Claude is given no tools, so it can only return text, and the route only reads MongoDB and DynamoDB; every change to a station still goes through the authenticated command and settings endpoints.
- **Refusals and errors:** the request enables the API's server-side refusal fallback (`fallbacks: "default"`), and if the final answer is still a refusal the user gets a polite "can't answer that" message. A question that is empty or over 500 characters gets 400; no token gets 401; Claude API failures (rate limit, overload, timeout, connection, rejected request) get 502 with a readable message; a missing or rejected API key gets 503. The SDK timeout (25 s) stays under API Gateway's 30 s limit.

## 3. File descriptions

| File | Description |
|---|---|
| `station/station.ino` | Station firmware: sensor reading, automatic state machine (Watching/Dosing/Soaking), manual mode, safety limits, BLE service, command parsing, telemetry every 5 s and after every change |
| `station/config.h` | Per-station settings: `DEVICE_ID`, BLE UUIDs, pins, calibration values, default settings |
| `gateway/gateway.ino` | Gateway firmware: BLE scan and connections to two stations, queue from BLE to MQTT, telemetry publishing, command routing by device ID, Wi-Fi/MQTT reconnects, status line |
| `gateway/config.h` | Gateway constants: BLE UUIDs, Thing name, `MAX_STATIONS`, retry and scan intervals, `FAKE_READINGS` test switch |
| `gateway/secrets.example.h` | Template for the git-ignored `secrets.h` (Wi-Fi, AWS endpoint, certificates) |
| `cloud/app.js` | Express app: static files, body parsing, API routes, JSON error handler |
| `cloud/server.js` | Local runner on port 3000 |
| `cloud/lambda.js` | Lambda handler wrapping the app with serverless-http |
| `cloud/db.js` | Mongoose connection to MongoDB Atlas |
| `cloud/middleware/auth.js` | X-Auth JWT check, sets `req.username` |
| `cloud/models/user.js` | User model (username, bcrypt hash) |
| `cloud/models/device.js` | Station model (`deviceId`, name, owner, automatic settings) |
| `cloud/models/reading.js` | DynamoDB query for a station's newest readings |
| `cloud/lib/iot.js` | Publishes one command to `irrigation/<id>/command` through AWS IoT (`IOT_ENDPOINT`); comments explain the routing to one station |
| `cloud/routes/users.js` | Register and log in |
| `cloud/routes/devices.js` | List and register stations, readings, command and settings endpoints |
| `cloud/routes/assistant.js` | AI assistant endpoint: gathers the user's station data, asks Claude, returns the answer (read-only) |
| `cloud/public/index.html` | Home page: application, sensors and outputs, automatic control, architecture, team contributions |
| `cloud/public/references.html` | References: APIs, libraries, external code, how AI tools were used |
| `cloud/public/register.html`, `login.html` | Register and log in forms |
| `cloud/public/dashboard.html` | Dashboard page (cards are built by `js/dashboard.js`) |
| `cloud/public/assistant.html` | AI assistant chat page |
| `cloud/public/js/api.js` | Token storage, authenticated requests, log out, nav on every page |
| `cloud/public/js/dashboard.js` | Station cards, polling, controls, command confirmation from reported state, settings form |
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
| `docs/demo-video.md`, `docs/pitch-video.md`, `docs/milestone-video.md` | Video scripts |

The table matches the merged tree (`final/integration`). If the station v2 firmware adds files, add them here.

## 4. Results

Each item below needs a screenshot, a photo or a short recording, saved in `docs/img/` and embedded here with a one-sentence caption. TODO: capture all of them.

| # | Evidence needed | Shows |
|---|---|---|
| R1 | TODO: photo of both stations, wired, with the gateway | Hardware for both nodes |
| R2 | TODO: Serial Monitor of each station printing readings every 5 s | Both nodes read sensors periodically |
| R3 | TODO: gateway Serial Monitor with `stations=2 PLANT-01 PLANT-02` and publishes from both | BLE from both nodes to the gateway |
| R4 | TODO: AWS IoT MQTT test client subscribed to `irrigation/#` with telemetry from both stations and a command | Telemetry and commands through AWS IoT Core |
| R5 | TODO: DynamoDB `Readings` items for PLANT-01 and for PLANT-02 | Records stored per device |
| R6 | TODO: dashboard with both station cards (desktop) | Both nodes shown separately with reported state |
| R7 | TODO: dashboard on a phone and a tablet width | Responsive design |
| R8 | TODO: automatic control: soil dried below `soilMin` → pump runs `doseSec` → soaking (photo/video + card + readings) | Automatic control |
| R9 | TODO: manual control: switch to manual, run pump, stop pump, back to auto, with the card waiting and then confirming | Manual control, reported state |
| R10 | TODO: command to PLANT-02 changes only PLANT-02 (both cards and both Serial Monitors before/after) | Device-specific command routing |
| R11 | TODO: settings change saved and reflected in the next reading | Settings endpoint |
| R12 | TODO: `GET /api/devices` without a token → 401; dashboard logged out | Protected actions need authentication |
| R13 | TODO: error message when a command can't be sent or data can't be loaded | Error feedback |
| R14 | TODO: reconnect tests: station unplugged 30 s, hotspot off 1 min, phone data off, gateway reset; each recovers without touching the stations (gateway log + DynamoDB timestamps) | Reconnects |
| R15 | TODO: assistant answering a question about PLANT-01, one about PLANT-02, and one the data can't answer | AI assistant |
| R16 | TODO: home and references pages | Project pages |

TODO: a short table of recorded readings (time, station, soil, water, mode, pump) exported from DynamoDB for a period that includes one automatic watering per station.

## 5. Lessons learned

1. Pinning toolchain versions matters as much as the code, because the ESP32 core 4.0.0 update broke NimBLE-Arduino and only staying on 3.3.13 kept the gateway compiling.
2. Agreeing on the interfaces first (BLE UUIDs, JSON fields and MQTT topics in `docs/interfaces.md`) let the station, gateway, AWS and website be built separately and still fit together, and it let a new sensor type be added for the milestone without any AWS change.
3. Sensor values should always be validated before they are reported, because a failed DHT read showed up as a believable 0.0 °C until we checked for NaN bits and all-zero reads.
4. It pays to identify hardware precisely before uploading, since the board we thought was a XIAO turned out to be a nice!nano v2 with a different SoftDevice and needed a different board setting.
5. Working in an AWS account we did not control taught us to write the cloud setup as one re-runnable script that checks permissions first and returns only non-secret output, which was easier to repeat than clicking through the console.
6. Least-privilege roles are practical: the Lambda can only query one table and publish to command topics, and the GitHub deploy role can only update one function's code, so no long-lived AWS keys were ever stored in the repository or in GitHub.
7. Callbacks in embedded networking code must stay short; handing BLE notifications to `loop()` through a queue instead of publishing from the callback keeps the BLE and MQTT stacks from interfering with each other.
8. A web control should show what the device reports rather than what was requested, because a command can be accepted by the cloud and still never reach a station that is out of range.

## 6. Challenges and how we solved them

1. **The Seeed nRF52 core would not build on macOS.** Its upload step calls `python`, which macOS no longer provides, so we added a `platform.local.txt` in the board package folder that points the UF2 step at `/usr/bin/python3`.
2. **NimBLE-Arduino 2.5.2 failed to compile with the ESP32 core 4.0.0** (a `ble_npl_event` error). We pinned the ESP32 core to 3.3.13 and documented in the README and the log that the IDE's update to 4.x must be declined.
3. **The AWS account belongs to a university organization that blocks console passwords for IAM users**, so Rafael could not be given console access. We changed the plan so that Evan runs a single script, `aws/evan-aws.sh`, in CloudShell with a bundle Rafael prepares, and sends back a file with only the endpoint, website address and certificate.
4. **The same organization blocked DynamoDB, IoT and Lambda in every region except us-east-2**, and the first run stopped halfway at `CreateTable`. We made the script check access to each service before creating anything, accept a `REGION` setting and default to us-east-2, after which it completed with every check passing.
5. **The first station upload failed with a DFU `ClearCommError`.** Reading the bootloader's `INFO_UF2.TXT` showed that the board was a nice!nano v2 with SoftDevice S140 6.1.1 rather than a XIAO, so we built it as an Adafruit Feather nRF52840 Express.
6. **No soil sensor was available for the milestone.** We used a DHT temperature/humidity sensor, added `temp`, `hum` and `tempMax` fields to the telemetry, updated the dashboard to show them, and confirmed with the TA that it met the requirement.
7. **Failed DHT reads were reported as 0.0 °C.** The nRF52 cores compile with `-ffast-math`, which makes `isnan()` always false, so the firmware now checks the NaN bit pattern directly and rejects all-zero readings.
8. **The gateway was not detected by the PC.** The USB-C cable was charge-only, and switching to a data cable fixed it.
9. **Every website update needed Evan to re-run the bundle.** We set up a GitHub Actions workflow that signs in through GitHub OIDC as a role limited to updating the Lambda's code, so merging to `main` now deploys the site without anyone handling AWS keys.

TODO: add real challenges from the final phase (two-station testing, commands end to end, reconnect tests, pump wiring) once they are logged in `docs/log.md`.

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
- Seeed Studio XIAO nRF52840: <https://wiki.seeedstudio.com/XIAO_BLE/>
- nice!nano documentation: <https://nicekeyboards.com/docs/nice-nano/>
- Arduino core for the ESP32 (Espressif): <https://github.com/espressif/arduino-esp32>
- NimBLE-Arduino: <https://github.com/h2zero/NimBLE-Arduino>
- PubSubClient: <https://github.com/knolleary/pubsubclient>
- ArduinoJson: <https://arduinojson.org/>
- Adafruit DHT sensor library: <https://github.com/adafruit/DHT-sensor-library>
- nRF Connect for Mobile (Nordic Semiconductor), used to test station BLE
- TODO(hardware): datasheets or product pages for the final sensors, pump and MOSFET

**Cloud and web**
- AWS IoT Core developer guide: <https://docs.aws.amazon.com/iot/latest/developerguide/>
- AWS IoT rules: <https://docs.aws.amazon.com/iot/latest/developerguide/iot-rules.html>
- Amazon DynamoDB developer guide: <https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/>
- AWS Lambda: <https://docs.aws.amazon.com/lambda/latest/dg/> · API Gateway HTTP APIs: <https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api.html>
- AWS SDK for JavaScript v3 (`client-dynamodb`, `lib-dynamodb`, `client-iot-data-plane`): <https://docs.aws.amazon.com/AWSJavaScriptSDK/v3/latest/>
- GitHub Actions OpenID Connect with AWS: <https://docs.github.com/en/actions/deployment/security-hardening-your-deployments/configuring-openid-connect-in-amazon-web-services>
- Express: <https://expressjs.com/> · Mongoose: <https://mongoosejs.com/> · MongoDB Atlas: <https://www.mongodb.com/atlas>
- bcryptjs: <https://github.com/dcodeIO/bcrypt.js> · jwt-simple: <https://github.com/hokaccha/node-jwt-simple> · serverless-http: <https://github.com/dougmoscrop/serverless-http> · morgan: <https://github.com/expressjs/morgan>

**AI tools**
- **Claude via Claude Code (Anthropic):** used throughout the project as a coding assistant. It drafted the station and gateway firmware, the AWS setup and deploy scripts, the Express API, the web pages, the API documentation, this report and the video scripts, and it helped debug build and AWS errors. Team members reviewed the code, tested it on the real hardware and AWS, and corrected it before merging; the build log records the problems found in testing. TODO: each member adds anything else they used AI tools for.
- **Claude API (Anthropic), model `claude-opus-5-5`:** used at run time by the AI device assistant (section 2.9), which sends the user's own station data as context with each question. Documentation: <https://docs.anthropic.com/>
