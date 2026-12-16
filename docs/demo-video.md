# Demo video script (15–20 minutes, three speakers)

Rubric: 20 minutes maximum (15–20 asked), about **7–10 minutes of user experience and 7–10 minutes of code and implementation**, saying how each requirement is addressed.

**Total length: 18:00.** The video has **three blocks, one per speaker, with two handoffs**. Inside each block the speaker first shows their part working (user experience) and then walks through the code for it.

| Speaker | Area | Block | Length | Demo part | Code part | Narration | Speaking time at 140 words/min | Left for actions on screen |
|---|---|---|---|---|---|---|---|---|
| Peter | Hardware: the two room nodes (DHT11 and LEDs), node firmware, BLE | 0:00–5:45 | 5:45 | 0:00–2:35 (2:35) | 2:35–5:45 (3:10) | 677 words | 4:50 | 0:55 |
| Evan | IoT infrastructure: gateway and AWS | 5:45–11:30 | 5:45 | 5:45–8:10 (2:25) | 8:10–11:30 (3:20) | 631 words | 4:30 | 1:15 |
| Rafael | Website, accounts, assistant, testing | 11:30–18:00 | 6:30 | 11:30–15:55 (4:25) | 15:55–18:00 (2:05) | 705 words | 5:02 | 1:28 |
| **Total** | | | **18:00** | **9:25 user experience** | **8:35 code** | **2,013 words** | 14:22 | 3:38 |

Rafael's block is 45 seconds longer because most of the user experience is on the website. The time left over in each block is for what happens on screen without talking: a sensor reacting and recovering, typing, pages loading, the assistant answering, pointing at code. If a block runs long, cut waiting time in the edit, not requirements.

Each shot ends with the requirement it covers in **[brackets]**. Say the requirement in words, as the narration does; the graders listen for it. The full list is in the requirement-coverage table near the end.

**Status (Dec 15):** both rooms, the gateway, AWS and the live site have been run together, and most of the shots below have been rehearsed once (results in `docs/log.md` and in section 4 of `docs/report.md`). Rehearsed and working: the automatic rule in each room by breathing on its DHT11, both nodes through the gateway to AWS IoT at once, the hotspot turned off (`wifi=down`, Bluetooth kept), both dashboard cards updating, Room 2 "Fan on" and "Auto" from the site, thresholds on Room 1, Rename, and the three assistant questions. **Not rehearsed yet:** registering a device on camera, a command to an unplugged node, the logged-out 401 in a browser, turning the hotspot back on (no reconnect time was measured), and the phone and tablet widths of the restyled site. Nothing has been recorded. **Correct after each take:** if the hardware or the site behaves differently, change the narration to what actually happens, and log it in `docs/log.md`. No readings are quoted in the narration; read the real ones from the screen.

The device IDs `PLANT-01`/`PLANT-02` and the `irrigation/…` topics will be visible on screen. Peter explains them once at 0:22.

## Before recording

- [ ] The phone hotspot on, with its Maximize Compatibility setting (2.4 GHz) turned on. The gateway cannot join a 5 GHz network and loops on "connecting to Wi-Fi".
- [ ] Open the live site once before recording and reload it if a page looks broken (the first requests after a deploy answered 500 on Dec 15, before the `db.js` fix; none since).
- [ ] Log in as the demo account (`demo`; the login is in the README). It owns both nodes, named **Room 1** (`PLANT-01`) and **Room 2** (`PLANT-02`). If a card shows another name, rename it with the card's **Rename** button.
- [ ] Both room nodes powered (USB for each board), both in **auto**, real readings (not null) arriving every 5 s, both fan LEDs off. If the rooms are at or above the 26 °C limit (on Dec 16 both were about 27 °C, so both fans were on), either wait until they are below 25 °C or raise the temperature limit on both cards (for example to 30) before recording, and say at 1:05 that the limit is set to 30. Room 1's board is the 13-pin Pro Micro clone; Room 2's is the nice!nano.
- [ ] Thresholds at the defaults (26 °C, 60 %) for the breath shot. Rehearsed on Dec 15: with the rooms at about 24 °C and 23–31 % humidity, breathing on a DHT11 took the humidity well above 60 % within seconds (97 % in Room 1, 84 % in Room 2) and the fan LED turned on; it turned off again when the humidity was back at about 39–42 % (the rule needs 55 % or less: 5 % below the threshold). So it is the humidity, not the temperature, that turns the fan on in this shot. Keep the two nodes far enough apart that breathing on one does not reach the other. TODO (Peter): time the recovery to `fan OFF` in a rehearsal; it was not timed.
- [ ] For the threshold shot at 13:40, lower the **humidity** threshold below the room's current humidity and say that this is what you are doing. Rehearsed on Room 1 on Dec 15: `humMax` 11 turned the fan on within about a second, 15 kept it on, and 60 turned it off. The shot uses Room 2, where it has not been tried: TODO (Rafael): rehearse it on Room 2 and write the value used here.
- [ ] **Peter:** a camera on both nodes so both fan LEDs and both status LEDs are visible (two LED colours per node make them easy to tell apart); each node's Serial Monitor at 115200; VS Code with `station/config.h` and `station/station.ino`.
- [ ] **Evan:** the gateway on USB with its Serial Monitor at 115200 showing `status: wifi=ok mqtt=ok stations=2 PLANT-01 PLANT-02` (`FAKE_READINGS` is `0`); the AWS console in region **us-east-2** with the IoT Core **MQTT test client** subscribed to `irrigation/#`, DynamoDB **Readings → Explore table items**, and the Lambda function `irrigation-app`; the phone hotspot the gateway uses, ready to turn off and on (rehearsed on Dec 15 only as far as turning it off: the log showed `wifi=down` and both nodes stayed connected over Bluetooth); VS Code with `gateway/gateway.ino`, `gateway/secrets.example.h`, `cloud/lib/iot.js`, `aws/evan-aws.sh`, `cloud/models/reading.js`, `cloud/lambda.js`, `.github/workflows/deploy.yml`. Only Evan can open the AWS console, so these shots are recorded on his screen.
- [ ] **Evan:** someone logged in to the website to press **Fan on** on Room 2 during the shot at 6:20 (and to set Room 2 back to **Auto** afterwards).
- [ ] **Rafael:** the live site logged out; a second tab ready for `/api/devices`; the device toolbar ready for phone and tablet widths; VS Code with the files for 15:55 onward open in order.
- [ ] **Rafael, device registration:** both IDs belong to the `demo` account and the API has no delete endpoint, so the shot at 11:55 shows a new account being refused `PLANT-01` ("That station is already registered", seen on Dec 15) and then continues as `demo`. Pick a username for the new account that isn't taken, and use a password of 8 or more characters.
- [ ] The slides below, one deck, in speaker order.
- [ ] Do Not Disturb on. **Nothing secret on screen:** no `cloud/.env`, `gateway/secrets.h`, `gateway/certs/`, Lambda environment variables, Atlas connection string, tokens in DevTools, Wi-Fi password. Type passwords only into password fields.
- [ ] Practice once with a timer and write the real times into the coverage table.

## Part 1: Peter, the hardware and the room nodes (0:00–5:45)

Demo 0:00–2:35, code 2:35–5:45.

| Time | On screen (shot or slide) | Says |
|---|---|---|
| 0:00–0:22 | Slide 1 (title), or the team on camera | Hi, we're Peter, Evan and Rafael, and this is Two-Room Smart Ventilation. I built the two room nodes, Evan set up the gateway and AWS, and Rafael built the website and tested the system. Each of us shows our part working, and then the code behind it. |
| 0:22–1:05 | Camera on both nodes; point at each part. Then Slide 2 **[Two sensor nodes with unique IDs, sensors and outputs]** | The first requirement is two sensor nodes, each with its own ID. Room 1 is device PLANT-01, and Room 2 is PLANT-02. Both are the same circuit: Room 1 on a Pro Micro clone, Room 2 on a nice!nano. A DHT11 measures temperature and humidity. This LED stands in for the room's fan: when it is lit, the fan would be running. The second LED is the status LED, which lights in manual mode. The PLANT names come from our first version, an irrigation project. AWS was already set up, so we kept the IDs. |
| 1:05–1:52 | Breathe on Room 1's DHT11; camera on both nodes so both fan LEDs are in frame, with Room 1's Serial Monitor beside it (cut the waiting) **[Automatic control from sensor readings; rooms independent]** | Automatic control runs on the node itself, with no website involved. Room 1 is in auto. I'm breathing on its DHT11 to raise the humidity. When the temperature or the humidity reaches its threshold, the node turns its fan LED on. Here the humidity passes sixty percent within seconds, and the Serial Monitor prints fan ON. Room 2's LED stays off, because Room 2's own readings have not changed. |
| 1:52–2:35 | Keep the camera on both nodes until Room 1's LED goes out and its Serial Monitor prints `fan OFF` (cut the waiting); then Room 2's Serial Monitor **[Hysteresis; periodic readings from each node]** | The fan turns off only when the room is back below both thresholds by a margin, so it doesn't switch on and off around one value. There: fan OFF. This is Room 2's Serial Monitor. It sends its own ID and its own readings every five seconds, and its fan stayed off the whole time. So that is two rooms, each reading its sensor every five seconds and controlling its own output. Later, Rafael turns Room 2's fan on by changing its threshold from the website. |
| 2:35–3:20 | `station/config.h`: `#define ROOM`, `DEVICE_ID`, the pin constants (`SENSOR_PWR_PIN`, `DHT_PIN`, `OUTPUT_PIN`, `STATUS_LED_PIN`), `TEMP_MAX_DEFAULT`, `HUM_MAX_DEFAULT`, then `ROOM2_SENSOR` and `ROOM2_OUTPUT`. Slide 3 while naming the pins **[Node IDs; the circuit]** | Now the code. Both rooms run one sketch, station.ino. In config.h, this one line, ROOM, picks the device ID. The ID is also the Bluetooth name and the id field in every reading. Below are the pins: the DHT11 on pin 18, the fan LED on pin 11 and the status LED on pin 23. Those are pads 002, 006 and 011. The sensor's power comes from pad 031 in Room 1 and pad 029 in Room 2. The default thresholds are 26 degrees and 60 percent. A thermistor and a servo are options we did not build. |
| 3:20–4:00 | `station/station.ino`: `loop()`, `sampleIfDue()`, `readSensor()`, `isBadFloat()` **[Periodic sensing]** | The loop never blocks. There is no delay, only timers. Every five seconds, sampleIfDue reads the sensor, applies the automatic rule and sends a reading. readSensor reads the DHT11 and accepts the result only if it is real. It uses isBadFloat, because the usual not-a-number check doesn't work on this board, and it rejects the all-zero result of a failed read. A failed read is tried again, up to three tries in all. Then the node repeats the last good values for at most six samples, and after that it sends null. |
| 4:00–4:35 | Slide 4, then `station.ino`: `autoControl()`; `TEMP_HYST` and `HUM_HYST` in `config.h` **[Automatic control rule]** | autoControl is the automatic rule. It does nothing in manual mode. With no good reading it turns the fan off, to be safe. Otherwise the fan goes on when the temperature or the humidity reaches its threshold. It goes off only when both are below their thresholds by the hysteresis margin: one degree and five percent. In between, it keeps its state. |
| 4:35–5:15 | `station.ino`: `driveOutput()`, `setOutput()`, `setMode()`, `handleCommand()` **[Outputs: fan LED and status LED; manual and back to auto on the node]** | The outputs. driveOutput sets the fan LED's pin high or low. setOutput calls it only when the state really changes, and asks for an immediate report. setMode lights the status LED in manual mode. A fan command from the website goes through handleCommand, which switches the node to manual and then sets the fan. The auto command hands control back and applies the rule at once. An invalid command is ignored as a whole. |
| 5:15–5:45 | `station.ino`: `setupBle()`, `sendTelemetry()`, `onCommand()`, `serviceCommand()`. Slide 5 **[BLE on the node]** | Last, Bluetooth Low Energy. setupBle creates one service with two characteristics: telemetry, which notifies, and command, which the gateway writes. sendTelemetry builds the JSON reading and notifies it. Commands arrive in onCommand, which only saves them, and the loop handles them in serviceCommand. After any change the node reports at once. Evan takes it from the gateway. |

### Slides (Peter)

- **Slide 1: Two-Room Smart Ventilation**
  - Peter: room nodes · Evan: gateway and AWS · Rafael: website and testing
  - Each part: demo, then code
- **Slide 2: Two rooms, two identical nodes**
  - Visual: photo of both nodes with labels (TODO photo)
  - Room 1 `PLANT-01` · Room 2 `PLANT-02`
  - Each: DHT11 → fan LED, plus a status LED
- **Slide 3: The node circuit**
  - Visual: circuit diagram (TODO diagram and photo of one built node)
  - DHT11: data → pad `002` (pin 18); `+` → a pin driven HIGH (Room 1 `031`, Room 2 `029`); `−` → `GND`
  - Fan LED: pad `006` (pin 11) → LED → 220–330 Ω → `GND`
  - Status LED: pad `011` (pin 23) → LED → 220–330 Ω → `GND`
- **Slide 4: Automatic control rule with hysteresis**
  - Visual: a band diagram: ON at the threshold, OFF below the margin, no change in between (TODO diagram)
  - ON: temp ≥ `tempMax` or hum ≥ `humMax`
  - OFF: temp ≤ `tempMax` − 1 °C and hum ≤ `humMax` − 5 %
  - No good reading → off
- **Slide 5: One sketch, two rooms**
  - Code: `#define ROOM` in `station/config.h`
  - Code: `loop()` → `serviceCommand()`, `sampleIfDue()`, `reportIfChanged()`
  - BLE: one service, telemetry (notify) + command (write)

## Part 2: Evan, the gateway and AWS (5:45–11:30)

Demo 5:45–8:10, code 8:10–11:30.

| Time | On screen (shot or slide) | Says |
|---|---|---|
| 5:45–6:20 | Camera on the gateway, then its Serial Monitor: the `status:` line and the `published irrigation/…/telemetry` lines. Slide 6 **[BLE from both nodes to the gateway; AWS IoT over MQTT with TLS]** | This is the gateway, an ESP32 DevKit. It is the Bluetooth Low Energy central, connected to both nodes at once. It is also connected to AWS IoT Core over MQTT with TLS, on port 8883, using its own device certificate. The status line shows Wi-Fi ok, MQTT ok and two stations, PLANT-01 and PLANT-02. Every reading it receives is published to that node's own telemetry topic. |
| 6:20–6:55 | AWS IoT console, MQTT test client subscribed to `irrigation/#`; a teammate presses **Fan on** on Room 2; then the gateway's `command → PLANT-02 sent` line **[Telemetry and commands through AWS IoT Core; command routing]** | In the AWS IoT console, the MQTT test client is subscribed to all of our topics. Telemetry arrives from both rooms every five seconds. Now a command is sent from the website to Room 2. It appears on the topic `irrigation/PLANT-02/command`, and only there. The gateway's log shows it was written to PLANT-02. Nothing was sent to PLANT-01. |
| 6:55–7:25 | DynamoDB `Readings`: items for `PLANT-01`, then `PLANT-02`. Then the Lambda function `irrigation-app` (code tab only, not Configuration) **[IoT rule stores readings per device; cloud hosting]** | An IoT rule stores every telemetry message in the DynamoDB table Readings. The partition key is the device ID, taken from the topic, and the sort key is the timestamp. Each item holds that room's temperature, humidity, mode and fan state. The website and its API run in one Lambda function behind an API Gateway HTTP API, so there is no server to manage. |
| 7:25–8:10 | Turn the hotspot off; gateway Serial Monitor shows `wifi=down` and still lists both nodes; turn it on; `MQTT connected, subscribed to irrigation/+/command`; MQTT test client shows telemetry again (cut the waiting) **[Reconnection after Wi-Fi and MQTT loss]** | Now a reconnection test. I turn off the hotspot that the gateway uses. The log shows Wi-Fi down, then MQTT down on a later status line, and the gateway retries every five seconds. Both nodes stay connected over Bluetooth. The nodes keep running their automatic control, because that doesn't need the cloud. I turn the hotspot back on. The gateway reconnects to Wi-Fi, reconnects to AWS IoT, subscribes to the command topics again, and readings from both rooms resume. |
| 8:10–8:50 | `gateway/gateway.ino`: `ScanCallbacks::onResult()`, `connectToStation()`, the `Station` struct **[Gateway connects to both nodes]** | The gateway code is gateway.ino. In the scan callback, onResult, the gateway accepts only a device that advertises our service UUID, has a name starting with PLANT, and isn't already connected. connectToStation then connects, subscribes to the telemetry characteristic, and stores the node's ID with its command characteristic in one of two slots. That table of slots is what makes routing by device ID possible. |
| 8:50–9:30 | `gateway.ino`: `notifyCB()`, `publishReading()`, then the TLS lines in `setup()`; `gateway/secrets.example.h` (never `secrets.h`) **[MQTT over TLS]** | Readings arrive in notifyCB. It runs on the Bluetooth task, so it only copies the message into a queue. The main loop takes it out, and publishReading reads the id from the JSON, checks it, and publishes the reading unchanged to that node's telemetry topic. In setup, the TLS client gets Amazon's root certificate, the device certificate and its private key. Those are in secrets.h, which is not in the repository. This is the example file. |
| 9:30–10:15 | Slide 7 (command path), then `cloud/lib/iot.js`: `commandTopic()`, `publishCommand()`; then `gateway.ino`: `onMqttMessage()`, `findStation()` **[A command reaches exactly one node]** | Here is how a command reaches exactly one node. The API calls publishCommand in `cloud/lib/iot.js`, which publishes the JSON to a topic that contains the device ID. The ID is in the topic, not in the payload. The gateway subscribes to the command topics of all nodes. In onMqttMessage it takes the ID out of the topic, calls findStation to get that one connection, and writes the command to that node's characteristic only. If that node isn't connected, the command is dropped and logged. It is never sent to the other room. |
| 10:15–10:45 | `gateway.ino`: `ensureWiFi()`, `ensureMqtt()`, `ClientCallbacks::onDisconnect()` **[Reconnection code]** | Reconnection is three functions. ensureWiFi and ensureMqtt run on every pass of the loop and retry every five seconds. Between tries the loop keeps running; only the secure connection to AWS itself makes it wait. ensureMqtt subscribes again after each reconnect. When a node drops, onDisconnect frees its slot and starts scanning, so the node is found again when it comes back. |
| 10:45–11:10 | `aws/evan-aws.sh`: the rule SQL and the IoT policy; then `cloud/models/reading.js`: `latest()` **[IoT rule and DynamoDB]** | The AWS side is created by one script, `aws/evan-aws.sh`. This is the rule's SQL: select everything, add the device ID from the topic and a timestamp, from the telemetry topics. The gateway's IoT policy allows only our client ID and our topics. The API reads the stored readings with latest, newest first. |
| 11:10–11:30 | `cloud/lambda.js`, then `.github/workflows/deploy.yml` **[Cloud hosting and deployment]** | lambda.js wraps the same Express app for Lambda. This GitHub Actions workflow deploys the site on every push to main that changes the cloud folder. It signs in through OpenID Connect, so no AWS keys are stored. Rafael shows the website. |

### Slides (Evan)

- **Slide 6: Architecture**
  - Visual: architecture diagram: 2 nodes → BLE → ESP32 gateway → MQTT/TLS (port 8883) → AWS IoT Core → IoT rule → DynamoDB; Lambda + API Gateway → website
- **Slide 7: How a command reaches one node**
  - Visual: flow diagram: website → `POST /api/devices/:id/command` → `publishCommand()` → topic `irrigation/PLANT-02/command` → gateway `onMqttMessage()` → BLE write to `PLANT-02` only
- **Slide 8: MQTT topics**
  - `irrigation/{id}/telemetry`: gateway → AWS
  - `irrigation/{id}/command`: AWS → gateway
  - The gateway subscribes to `irrigation/+/command`
- **Slide 9: Storing readings**
  - Code: rule SQL `SELECT *, topic(2) AS deviceId, timestamp() AS ts FROM 'irrigation/+/telemetry'`
  - DynamoDB `Readings`: partition key `deviceId`, sort key `ts`
- **Slide 10: Reconnection**
  - Code: `ensureWiFi()`, `ensureMqtt()` in `gateway.ino`: retry every 5 s
  - Code: `ClientCallbacks::onDisconnect()`: free the slot, scan again
  - Rooms keep their automatic control while offline

## Part 3: Rafael, the website, the assistant and testing (11:30–18:00)

Demo 11:30–15:55, code 15:55–18:00.

| Time | On screen (shot or slide) | Says |
|---|---|---|
| 11:30–11:55 | Home page, scroll; References page; device toolbar at phone width, then tablet width **[Project pages; third-party resources and AI-tool use; responsive design]** | This is the website. The home page explains the project, the sensors and outputs, what is automatic, the architecture and the team. The references page lists the third-party libraries and services, and how we used AI tools. The design is mobile first. Here it is at phone width, and at tablet width. |
| 11:55–12:30 | Create account (show the password-mismatch message once), log in, then **Add a room** with `PLANT-01`: the page shows "That station is already registered". Log out and log in as `demo` **[Accounts and device registration]** | I create an account. The form checks the username and that the two passwords match, and the server stores only a bcrypt hash of the password. Logging in returns a token that the page sends with every request. A node belongs to one account: when this new account tries to add PLANT-01, the server answers that it is already registered. So I log in as our demo account, which owns both rooms. |
| 12:30–12:55 | Dashboard: both cards; wait for one update **[Dashboard shows both nodes with reported state]** | Each room has its own card, updated every five seconds. A card shows that room's temperature, humidity, mode, fan state and thresholds, and when it last reported. Everything on a card is what the node itself reported. |
| 12:55–13:40 | Room 1 card: **Manual**, then **Fan on**; camera on both nodes. Then Room 2 card: **Fan on**; then Room 1 card: **Fan off** **[Manual control; reported state; per-node commands]** | Manual control. I switch Room 1 to manual and turn its fan on. The card says the command was sent and it is waiting for PLANT-01 to confirm. It changes nothing until a new reading from the node shows manual and fan on. On the node, the fan LED and the status LED are lit, and Room 2 is untouched. Now I turn Room 2's fan on, and then Room 1's off. Room 2 stays on. That is our test of per-node commands: a command for one room never changes the other. |
| 13:40–14:10 | Both cards: **Auto**. Then Room 2: lower the humidity threshold (`humMax`) below the current humidity reading, save; camera on both nodes; set it back **[Back to auto; automatic settings per node]** | Auto hands each room back to its sensor, and the status LEDs turn off. Thresholds are per room too. I lower Room 2's humidity threshold below its current humidity reading. The API validates it, saves it and sends it to Room 2 only. Once the node reports the new value, its fan LED turns on, and Room 1 doesn't change. Then I set it back. |
| 14:10–14:50 | Unplug Room 2's node; press **Fan on**; the card's failure message; the "Offline?" line; plug the node back in; gateway log, then the card (cut the waiting) **[Error feedback; reconnection after BLE loss]** | Error feedback. I unplug Room 2 and send it a command. After twenty seconds the card says PLANT-02 hasn't confirmed and may be offline, and it keeps showing the last state the node reported. After thirty seconds without a reading, the card also marks the room as possibly offline. I plug it back in. The gateway reconnects over Bluetooth by itself, and the readings resume. |
| 14:50–15:05 | Log out; open `/api/devices` in the second tab: status 401 **[Authentication on protected endpoints]** | Protection is in the API, not only in the page. Logged out, a request for my devices with no token gets a 401. |
| 15:05–15:55 | Log in; Assistant page; ask the three questions in the Says column one after another **[AI assistant: both devices, a measurement that isn't in the data, a time the data doesn't cover]** | The assistant is our extra credit. It loads my rooms and their last twenty readings, and then asks Claude with that data. "Which room is warmer, and what is each fan doing?" It names both rooms, quotes their numbers, and says whether each fan is running. "What is the carbon dioxide level in Room 2?" It says the data has no such measurement. "What was Room 1's temperature last month?" It says the data can't answer that. And it cannot send commands. |
| 15:55–16:20 | `cloud/routes/users.js`, then `cloud/middleware/auth.js` **[Accounts and authentication code]** | Now the code. In `routes/users.js`, registering hashes the password with bcrypt, and logging in returns a JSON Web Token. The middleware in auth.js checks that token, in the X-Auth header, on every protected route, and answers 401 without it. |
| 16:20–16:50 | `cloud/routes/devices.js`: `findOwnedDevice()`, `buildCommand()`, the `POST /devices/:id/command` route, the `PUT /devices/:id/settings` route **[Cloud API: validated, device-specific commands]** | In `routes/devices.js`, findOwnedDevice makes sure the room belongs to the logged-in user. buildCommand accepts only a mode command or a fan command, and rebuilds it with the known fields only. The route publishes it and answers 202 with the time it was sent, or 502 if AWS IoT fails. Thresholds are range checked and saved in MongoDB before they are sent; if that send fails, the reply says the thresholds were saved but not published. |
| 16:50–17:20 | `cloud/public/js/dashboard.js`: `outputOf()`, `hasHumidity()`, `sendCommand()`, `startPending()`, `checkPending()`. Slide 13 **[Reported state after commands; error feedback]** | In dashboard.js, outputOf and hasHumidity word each card from the reading itself, not from the node ID. After sendCommand, startPending makes the page poll every two seconds, and checkPending looks for a reading that is newer than the command and shows the expected state. If none arrives in twenty seconds, it reports the failure. That is how we show reported state, never assumed state. |
| 17:20–17:40 | `cloud/routes/assistant.js`: `deviceContext()`, `roomContext()`, `SYSTEM_PROMPT`, the `messages.create` call **[AI assistant code]** | In `routes/assistant.js`, deviceContext and roomContext gather the data first. The system prompt tells Claude to answer only from that data, to say so when it can't, and to refuse anything that isn't about the rooms or this website. Claude gets no tools. The reply names the model that answered, because the request allows a fallback model. |
| 17:40–18:00 | README, `docs/api.md`, a commented function; then Slide 15 **[Repository, README, code comments]** | The README has setup steps for every part, `docs/api.md` documents every endpoint, and the code is commented throughout. That is Two-Room Smart Ventilation. Thanks for watching. |

### Slides (Rafael)

- **Slide 11: The website**
  - Pages: Home (from the site name), Dashboard, Assistant, References, Log in, Create account
  - Mobile first: breakpoints at 600 px and 992 px
- **Slide 12: Accounts and protected endpoints**
  - `POST /api/users`, `POST /api/auth` → token
  - `X-Auth` header on every `/api/devices…` and `/api/assistant` request
  - No token → 401
- **Slide 13: Reported state, not assumed state**
  - Visual: timeline: button → 202 with `sentAt` → poll every 2 s → reading newer than `sentAt` → "Confirmed", or failure message after 20 s
  - Code: `sendCommand()`, `startPending()`, `checkPending()` in `dashboard.js`
- **Slide 14: AI assistant (extra credit)**
  - Data first: rooms from MongoDB, last 20 readings per room from DynamoDB
  - Code: `deviceContext()`, `roomContext()`, `SYSTEM_PROMPT` in `routes/assistant.js`
  - Read only: no tools, no commands
- **Slide 15: What we tested**
  - Visual: table of tests and results. Run on Dec 15:
    - Per-node routing: Room 2 "Fan on" reached only PLANT-02 (its two LEDs lit, Room 1 unchanged)
    - Back to auto: both LEDs off, "Confirmed by PLANT-02: switch to auto done."
    - Thresholds: Room 1 `humMax` 11 → fan on within a second; 60 → off; sent to PLANT-01 only
    - Automatic rule: Room 1 on at 97 % humidity, off at 42 %; Room 2 on at 84 %, off at 39 %
    - Room 1 for one hour: 614 readings, 1 empty
    - Hotspot off: `wifi=down`, both nodes still connected over Bluetooth
    - Assistant: three questions answered from both rooms' data
  - TODO (Rafael, Evan): logged-out 401 in a browser, node unplugged, and Wi-Fi back on were not run on Dec 15. Run them and add the results, or leave them off the slide

## Requirement coverage

Times are the planned ones. After the final edit, replace them with the real timestamps.

| Graded item | How it is addressed | Speaker | Demo | Code |
|---|---|---|---|---|
| Sensor nodes: two nodes with unique IDs, sensors and outputs | Room 1 `PLANT-01` and Room 2 `PLANT-02`: each a DHT11, a fan LED (the controlled output) and a status LED; one sketch, ID selected by `ROOM` | Peter | 0:22–1:05 | 2:35–3:20, 4:35–5:15 |
| Periodic sensing and automatic control | Reading every 5 s; `autoControl()` with hysteresis; output off without a good reading | Peter (Room 2 by threshold: Rafael) | 1:05–2:35, 13:40–14:10 | 3:20–4:35 |
| BLE between the nodes and the gateway | Node: `setupBle()`, notify and write characteristics. Gateway: central for both nodes | Peter, Evan | 5:45–6:20 | 5:15–5:45, 8:10–8:50 |
| Gateway | ESP32: BLE to MQTT bridge, command routing by device ID | Evan | 5:45–6:55 | 8:10–10:15 |
| AWS IoT (MQTT over TLS) | Device certificate, port 8883, topics `irrigation/{id}/telemetry` and `irrigation/{id}/command`, IoT policy | Evan | 5:45–6:55 | 8:50–9:30, 10:45–11:10 |
| Cloud backend and APIs | IoT rule → DynamoDB `Readings`; Express API in Lambda behind API Gateway; MongoDB for users and devices | Evan, Rafael | 6:55–7:25 | 10:45–11:30, 15:55–16:50 |
| Accounts and device registration | `POST /api/users`, `POST /api/auth`, `POST /api/devices`; bcrypt hashes; one owner per node | Rafael | 11:55–12:30 | 15:55–16:20 |
| Authentication on protected endpoints | `middleware/auth.js` on every device and assistant route; 401 without a token | Rafael | 14:50–15:05 | 15:55–16:20 |
| Dashboard: both nodes with reported state | One card per room, built from what each node reports | Rafael | 12:30–12:55 | 16:50–17:20 |
| Device controls: auto and manual, back to auto | Mode and output buttons; `{"cmd":"mode"}` and `{"cmd":"fan"}` | Rafael (node side: Peter) | 12:55–14:10 | 16:20–16:50, 5:15–5:45 |
| Device controls: reported state after a command | The card waits for a reading newer than the command | Rafael | 12:55–13:40 | 16:50–17:20 |
| Device controls: per-node commands | Device ID in the topic; the gateway writes to one node | Evan, Rafael | 6:20–6:55, 12:55–13:40 | 9:30–10:15 |
| Device controls: automatic settings per node | `PUT /api/devices/:id/settings`, validated, saved, sent to that node | Rafael | 13:40–14:10 | 16:20–16:50 |
| Device controls: error feedback | Failure message after 20 s without confirmation; "Offline?" after 30 s; 502 when a command can't be published to AWS IoT | Rafael | 14:10–14:50 | 16:20–17:20 |
| Project pages (project, team, references) | `index.html`, `references.html`, nav on every page | Rafael | 11:30–11:55 | |
| Responsive design | Mobile-first CSS with media queries at 600 px and 992 px | Rafael | 11:30–11:55 | |
| Third-party resources and AI-tool use | References page; said aloud at 11:30 | Rafael | 11:30–11:55 | |
| Repository, README, code comments | README setup per part, `docs/api.md`, comments in every file | Rafael | | 17:40–18:00 |
| AI assistant (extra credit): both devices | Question about which room is warmer and what each fan is doing | Rafael | 15:05–15:55 | 17:20–17:40 |
| AI assistant: a measurement that is not in the data | Carbon dioxide level, which no node measures; the assistant says the data doesn't have it | Rafael | 15:05–15:55 | 17:20–17:40 |
| AI assistant: a time the data doesn't cover | Last month's temperature; the assistant says the data can't answer that | Rafael | 15:05–15:55 | 17:20–17:40 |
| Reconnection after Wi-Fi and MQTT loss | `ensureWiFi()`, `ensureMqtt()`, resubscribe | Evan | 7:25–8:10 | 10:15–10:45 |
| Reconnection after BLE loss | `ClientCallbacks::onDisconnect()` frees the slot and rescans; the node advertises again | Rafael (demo), Evan (code) | 14:10–14:50 | 10:15–10:45 |

## TODOs for the team

- [x] **All:** both rooms built and tested end to end (Dec 15); the observed values are in "Before recording".
- [ ] **All:** rehearse the shots that have not been run yet (see the status note at the top) and correct the narration wherever a take differs; log anything new in `docs/log.md`.
- [ ] **Peter:** photo of the two nodes together (Slide 2) and of one built node (Slide 3); the circuit diagram for Slide 3 and the hysteresis diagram for Slide 4. Check that both built circuits match `station/WIRING.md` (a resistor on each LED, sensor connections as in the guide (Room 1 on `031` and `002`; Room 2 on `029` and `002`), LEDs on `006` and `011`, found by label and not by counting pins).
- [ ] **Peter:** in the Room 1 shot it was humidity that turned the fan LED on in rehearsal (97 %); the narration says so. Check that Room 2's LED really stays off: the Dec 15 test did not have both nodes in frame.
- [ ] **Peter:** time how long Room 1 takes to recover to `fan OFF` after breathing on the sensor (it turned off at 42 % in rehearsal; the time was not noted), so the cut at 1:52 is honest.
- [ ] **Evan:** the architecture diagram for Slide 6 (also needed by the report as `docs/img/architecture.png`) and the command-path diagram for Slide 7.
- [ ] **Evan:** record the AWS console shots on your screen in us-east-2. Show the Lambda's code tab only; its Configuration tab has the environment variables, which are secret.
- [ ] **Evan:** practise the whole hotspot test. Turning it off was rehearsed (`wifi=down`, Bluetooth kept); turning it back on was not, and no reconnect time was measured. Check what the status line prints for MQTT while Wi-Fi is down, and note how long the gateway takes to reconnect, so the cut is honest.
- [ ] **Rafael:** decide how device registration is shown on camera (see "Before recording"): both IDs already belong to the demo account.
- [ ] **Rafael:** run the three tests still open on Slide 15 (logged-out 401 in a browser, a command to an unplugged Room 2 with the 20-second message and the "Offline?" line, and, with Evan, Wi-Fi back on) and add the results. Leave out any test that was not run.
- [ ] **Rafael:** in the manual shot at 12:55, Room 1's manual controls and "Fan off" have not been tried from the site (only Room 2 "Fan on" and "Auto" were). Rehearse them.
- [ ] **Rafael:** check that lowering Room 2's humidity threshold turns its fan LED on in the take, and that Room 1's stays off (rehearsed on Room 1 only).
- [ ] **Rafael:** the phone and tablet widths at 11:30 have not been checked on the restyled site, and Slide 11's breakpoints (600 px and 992 px) must match the final CSS. Check both once the restyling is finished.
- [ ] **Rafael:** the three assistant questions passed on Dec 15 as narrated (it compared the rooms, said Room 2 does not measure carbon dioxide, and said it only has the 20 most recent readings). Check them again on recording day; if an answer is worded differently, describe what it actually said.
- [ ] **All:** the roles said in the opening shot must agree with the Team section of the home page (`cloud/public/index.html`), the README and the contribution table in `docs/report.md`.
- [ ] **All:** watch the final cut once: 15–20 minutes, each requirement said aloud, no secrets on screen. Put the real timestamps in the coverage table.
- [ ] **All:** upload to YouTube as **Unlisted**, check that it plays in a private window, and put the link in the README and the report (both still say TODO for the demo video link).
