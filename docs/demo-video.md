# Demo video script (15–20 minutes)

Rubric: 20 minutes or less (15–20 asked), about **7–10 minutes of user experience, then 7–10 minutes of code**, mentioning how each requirement is met.
Each shot lists what is on screen, what to say, and the requirement it covers (in **[brackets]**). Say the requirement out loud; the graders listen for it.

The device IDs `PLANT-01`/`PLANT-02` and the `irrigation/…` topics will be visible on screen. Shot 2 explains them once.

## Before recording

- [ ] Both room nodes powered and registered to the `demo` account as **Room 1** (`PLANT-01`) and **Room 2** (`PLANT-02`), both in **auto**, readings arriving every 5 s, both fans off.
- [ ] Thresholds set a little above each room's normal reading, so breathing on or cupping Room 1's sensor trips its fan within a few readings, and lowering Room 2's `tempMax` a few degrees below its reading trips Room 2's fan. Practice both once and note how long the DHT11 takes to react and to cool down.
- [ ] Gateway on USB with its Serial Monitor at 115200 showing `stations=2 PLANT-01 PLANT-02`; `FAKE_READINGS` is `0`.
- [ ] A camera (phone, or Continuity Camera in a window) on both nodes so the fans (TODO(fan): or the LEDs standing in for them) and mode LEDs are visible next to the dashboard.
- [ ] Wi-Fi the gateway uses (phone hotspot) ready to turn off and on.
- [ ] AWS console shots in Evan's account, region **us-east-2**: IoT Core **MQTT test client** subscribed to `irrigation/#`, and DynamoDB **Readings → Explore table items**. Only Evan can open them: record on his screen share and join the clips (TODO: depends on decision D4).
- [ ] Browser: the live site logged out; a second tab ready for `/api/devices`; the device toolbar ready for phone and tablet widths.
- [ ] VS Code with the repo at the final commit, large font, files for part 2 open in order.
- [ ] Do Not Disturb on. **Nothing secret on screen:** no `cloud/.env`, `gateway/secrets.h`, `gateway/certs/`, Lambda environment variables, Atlas connection string, tokens in DevTools, Wi-Fi password. Type the demo password only into the password field.
- [ ] Practice once and time both halves so each lands in 7–10 minutes.

## Part 1: user experience (about 7–10 minutes)

| # | On screen | Say | Covers |
|---|---|---|---|
| 1 | Team on camera, or the home page | "We're Rafael, Evan and Peter, and this is Two-Room Smart Ventilation: a node in each room that runs a fan by itself when the room gets too warm or too humid, a gateway that connects them to AWS, and a website to watch and control each room. First we'll show it working, then the code." | |
| 2 | Camera on both nodes and the gateway | "Each room node is an nRF52840 board with a DHT11 temperature and humidity sensor, a fan and a mode LED. Room 1 is device PLANT-01 and Room 2 is PLANT-02. Those IDs, and the 'irrigation' MQTT topics you'll see, are from our first version: the AWS setup was already live, so we kept the identifiers and gave the rooms names on the website. The ESP32 here is the gateway." | **[Two nodes with unique IDs; sensors (temperature, humidity) and outputs (fan, mode LED)]** |
| 3 | Home page, scroll; then References | "The home page explains the application, the sensor and outputs, what runs automatically, how the nodes, gateway, AWS and website connect, and what each of us did. The references page lists the libraries and APIs and how we used AI tools. The nav is on every page." | **[Project pages, references, AI-use notes]** |
| 4 | Log in as `demo` | "I'll log in with the demo account, which has both rooms. Passwords are stored only as bcrypt hashes, and logging in returns a token that the page sends with every request." | **[Accounts, log in]** |
| 5 | Dashboard: both cards; wait for two updates | "Each room has its own card: temperature, humidity, mode, fan state, thresholds and when it last reported. Both cards update every five seconds with the readings each node reports." | **[Dashboard shows both nodes separately with their latest readings and reported state]** |
| 6 | Gateway Serial Monitor, briefly | "The gateway is connected to both nodes over Bluetooth Low Energy and publishes each reading to AWS IoT Core over MQTT with TLS, on that node's own telemetry topic." | **[BLE from both nodes; AWS IoT over MQTT/TLS]** |
| 7 | Breathe on or cup Room 1's sensor; camera on Room 1's fan, then both cards | "Automatic control runs on the node. As Room 1's temperature or humidity reaches its threshold, Room 1's fan turns on by itself, and its card shows it. Room 2 doesn't change. When Room 1 cools down below the threshold by a margin, the fan turns off again; that margin stops it from flickering." | **[Automatic control from sensor readings, per room]** |
| 8 | Room 2 card: lower `tempMax` below its current temperature, save | "Thresholds are set per room from the dashboard. I'll lower Room 2's temperature threshold below its current reading. The API saves it, sends it to Room 2 only, and the card shows the new value once the node reports it. Room 2's fan now turns on automatically." Then set it back. | **[Change a node's automatic settings; validated; sent to that node]** |
| 9 | Room 1 card: switch to manual, then fan off | "Now manual control. I'll switch Room 1 to manual and turn its fan off. The card says the command was sent and it's waiting for Room 1, and nothing changes until the node's own reading confirms it. Then it shows manual and fan off. Room 2 is untouched." | **[Manual control; reported state, not assumed; a command to one node doesn't change the other]** |
| 10 | Room 1: back to auto | "Back to auto hands control back to the sensors, and the node re-evaluates right away, so the fan goes to whatever the readings say. Again the card waits for the node to confirm." | **[Back-to-auto command]** |
| 11 | MQTT test client (Evan's screen) | "In AWS IoT Core you can see telemetry from both rooms, and the commands we just sent on each room's own command topic." | **[Telemetry and commands through AWS IoT Core]** |
| 12 | DynamoDB Readings: items for PLANT-01, then PLANT-02 | "An IoT rule stores every message in DynamoDB. The partition key is the device ID taken from the topic, so every record says which room it came from." | **[IoT rule stores readings per device]** |
| 13 | Log out; open `/api/devices` in a tab (or DevTools) showing 401 | "Protected actions are enforced by the API, not just hidden in the page. Without a token, the API answers 401." | **[Protected actions need authentication]** |
| 14 | Log back in; unplug Room 2's node; send it a command; watch the card | "If a node is unreachable, the page says so: the command isn't confirmed and the card shows the room as offline instead of pretending it worked." | **[Clear feedback when a command can't be confirmed or data can't load]** |
| 15 | Plug Room 2 back in; gateway Serial Monitor, then the card | "The gateway notices the node is back, reconnects over BLE, and readings resume, without touching the node." | **[Reconnect after a BLE drop]** |
| 16 | Turn the hotspot off for a minute, then on; gateway Serial Monitor and dashboard (cut the waiting) | "Now the Wi-Fi. The gateway retries Wi-Fi and MQTT every five seconds, reconnects to AWS and resubscribes to commands, and both rooms come back on the dashboard." | **[Reconnect after Wi-Fi and MQTT drops]** |
| 17 | Device toolbar: phone width, tablet width | "The site is mobile first: here's the dashboard on a phone and on a tablet." | **[Responsive design]** |
| 18 | Assistant: "Which room is warmer right now?" | "The assistant loads my rooms and their recent readings first, then asks Claude with that data. It names the room and quotes the numbers." | **[AI assistant uses real data for both devices]** |
| 19 | Assistant: "Is the fan in Room 2 running, and why?" | "It answers from Room 2's reported fan state, mode and thresholds, and explains the reason." | **[AI assistant names the device; explains from its data]** |
| 20 | Assistant: "What was the temperature in Room 1 last month?" | "It only has recent readings, so it says the data can't answer that instead of guessing. It also can't change anything: changes go through the dashboard." | **[AI assistant says when the data can't answer; read-only]** |

## Part 2: code walkthrough (about 7–10 minutes)

| # | On screen | Say | Covers |
|---|---|---|---|
| 21 | `docs/interfaces.md` | "Everything hangs off these agreed formats: the BLE service and characteristics, the telemetry and command JSON, and the MQTT topics." | **[Shared interfaces]** |
| 22 | `station/config.h`, then `station/station.ino`: the 5-second reading and the automatic fan decision. TODO(firmware): name the functions once the ventilation firmware is final | "Both rooms run the same sketch; only the device ID changes, and it's the BLE name and the id in every reading. The loop never blocks. In auto, the fan turns on at either threshold and off only below both, with a margin." | **[Periodic sensing, automatic control, node IDs]** |
| 23 | `station.ino`: command handler | "Commands arrive as JSON on the command characteristic. A fan command switches to manual and holds; mode auto re-evaluates at once; settings change the thresholds. After any change the node reports right away, which is what the dashboard waits for." | **[Manual control, back to auto, settings, report after change]** |
| 24 | `gateway/gateway.ino`: `ScanCallbacks::onResult`, `connectToStation`, `notifyCB` and `publishReading` | "The gateway connects to up to two nodes that advertise our service and a PLANT name. Notifications go into a queue, and loop publishes each one to that node's telemetry topic." | **[Gateway gets data from both nodes]** |
| 25 | `gateway.ino`: `onMqttMessage` | "This is the routing. The gateway takes the device ID out of the command topic, finds that one connection, and writes the command only there. If that node isn't connected, the command is dropped, never sent to the other room." | **[Command routing to the intended node]** |
| 26 | `gateway.ino`: `ensureWiFi`, `ensureMqtt`, `ClientCallbacks::onDisconnect` | "Wi-Fi and MQTT retry every five seconds without blocking, MQTT resubscribes after reconnecting, and a lost node frees its slot so scanning finds it again." | **[Reconnects]** |
| 27 | `cloud/middleware/auth.js`, `cloud/routes/users.js` | "Passwords are hashed with bcrypt. Logging in returns a JWT; this middleware checks it on every protected route and answers 401 otherwise." | **[Authentication]** |
| 28 | `cloud/routes/devices.js`: command and settings routes, then `cloud/lib/iot.js` | "The command endpoint checks the token, that this user owns the room, and that the command is exactly a mode or a fan command, then rebuilds it and publishes it to that room's own IoT topic. It answers 202 with the time it was sent, or 502 if AWS IoT fails. Thresholds are validated, saved in MongoDB first and sent the same way." | **[Command endpoint validates node and command, publishes to its topic]** |
| 29 | `cloud/models/reading.js` and the IoT rule SQL in `aws/evan-aws.sh` | "Readings are read from DynamoDB newest first; the rule adds the device ID and timestamp." | **[AWS stores node data; endpoints read it]** |
| 30 | `cloud/public/js/dashboard.js`: the "Command confirmation" section (`pending`, `FAST_POLL_MS`, `CONFIRM_TIMEOUT_MS`) | "After a command, the card says it's waiting and changes nothing. It polls every two seconds until a reading newer than the command's sent time shows the expected state, and gives up after twenty seconds with a message. That's how the dashboard shows the reported state, not an assumed one." | **[Reported state after commands]** |
| 31 | `cloud/routes/assistant.js`: `deviceContext`, `SYSTEM_PROMPT`, the `messages.create` call, the refusal check | "The assistant loads the user's rooms from MongoDB and the last twenty readings of each from DynamoDB first, then sends them to Claude Opus 5.5 as JSON in the message, with the question. The system prompt tells it to answer only from that data, name the room, and say when the data can't answer. Claude gets no tools, so it can't send commands, and a refusal becomes a polite message." | **[AI assistant: LLM named, how data is supplied]** |
| 32 | `.github/workflows/deploy.yml`, `docs/api.md`, README | "Merging to main deploys to Lambda through GitHub OIDC, with no AWS keys stored. Every endpoint is documented in docs/api.md, and the README has setup for each part." | **[Repository, README, API docs]** |
| 33 | Team on camera or the dashboard | "That's Two-Room Smart Ventilation: two rooms, automatic and manual fan control, per-room commands through AWS IoT, and an assistant that answers from real data. Thanks for watching." | |

## After recording

- [ ] Watch it once: 15–20 minutes, user experience then code, each requirement said aloud, no secrets on screen.
- [ ] Upload to YouTube as **Unlisted**, check that it plays in a private window, and put the link in the README and the report (TODO: demo video link).
