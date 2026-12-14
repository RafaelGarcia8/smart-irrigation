# Demo video script (15–20 minutes)

Rubric: 20 minutes or less (15–20 asked), about **7–10 minutes of user experience, then 7–10 minutes of code**, mentioning how each requirement is met.
Each shot below lists what is on screen, what to say, and the requirement it covers (in **[brackets]**). Say the requirement out loud; the graders listen for it.

## Before recording

- [ ] Both stations (`PLANT-01`, `PLANT-02`) powered and registered to the `demo` account, in **auto** mode, readings arriving. Plants in pots, pumps in water, water jars filled.
- [ ] Have a way to make PLANT-01's soil read dry on camera (TODO(hardware): e.g. lift the soil sensor out of the soil, or a dry pot) so automatic watering can be shown.
- [ ] Gateway on USB with its Serial Monitor at 115200 showing `stations=2 PLANT-01 PLANT-02`; `FAKE_READINGS` is `0`.
- [ ] Phone hotspot on. A second station Serial Monitor (or each station's LEDs on camera) to prove a command reaches only one station.
- [ ] AWS console segments in Evan's account, region **us-east-2**: IoT Core **MQTT test client** subscribed to `irrigation/#`, and DynamoDB **Readings → Explore table items**. Only Evan can open them: record these shots on his screen share and join the clips.
- [ ] Browser tabs: the live site logged out, a second window with DevTools open (Network tab), the browser's device toolbar ready for phone/tablet widths.
- [ ] VS Code with the repo open at `main`, font size large; files to show open in tabs in the order of the code half.
- [ ] Do Not Disturb on. **Nothing secret on screen:** no `cloud/.env`, `gateway/secrets.h`, `gateway/certs/`, Lambda environment variables, Atlas connection string, tokens in the Network tab, Wi-Fi password, or the demo password typed in plain view (type it in the password field only).
- [ ] Practice once and time both halves so each lands in 7–10 minutes.

## Part 1: user experience (about 7–10 minutes)

| # | On screen | Say | Covers |
|---|---|---|---|
| 1 | Team on camera, or the home page | "We're Rafael, Evan and Peter, and this is Smart Irrigation: two plant stations that water themselves, a gateway that connects them to AWS, and a website to watch and control them. First we'll show it working, then the code." | |
| 2 | Camera on the hardware: both stations, then the gateway | "Each station is an nRF52840 board with its own ID, PLANT-01 and PLANT-02. Each one reads TODO(hardware: sensors) every five seconds and drives TODO(hardware: outputs). The ESP32-S3 here is the gateway." Point at each sensor and output. | **[Two nodes, unique IDs, ≥ 2 sensors, ≥ 2 outputs]** |
| 3 | Home page, scroll; then the References page | "The home page explains the application, the sensors and outputs, what runs automatically, how the stations, gateway, AWS and website connect, and what each of us did. The references page lists every library and API and how we used AI tools. Navigation is on every page." | **[Project pages, references, AI-use notes]** |
| 4 | Register a new account (a throwaway username), show a validation error, then log in as `demo` | "Registering checks the form first, and the server stores only a bcrypt hash. I'll log in with the demo account, which has both stations." | **[Accounts: register, log in]** |
| 5 | Dashboard with two cards | "Each station has its own card: its latest readings, its mode, its output state and when it last reported. The page refreshes every five seconds from DynamoDB." | **[Dashboard shows both nodes separately with reported state]** |
| 6 | Gateway Serial Monitor | "The gateway is connected to both stations over Bluetooth Low Energy and publishes each reading as JSON to AWS IoT Core over MQTT with TLS, on the topic irrigation, the station ID, telemetry." | **[BLE from both nodes; MQTT over TLS]** |
| 7 | Make PLANT-01's soil dry; camera on the pump and blue LED, then the dashboard | "Automatic control runs on the station itself. When PLANT-01's soil drops below its threshold, it waters for its dose time, then waits two minutes for the water to soak in before checking again. The card shows the pump on, then off, with no one pressing anything." | **[Automatic control from sensor readings]** |
| 8 | PLANT-01 card: switch to manual, then run pump 5 s, then stop pump | "Now manual control. When I switch to manual, the card says it's waiting for the station, and only changes when the station's own reading confirms it. Same for running the pump for five seconds, and stopping it." | **[Manual control; dashboard shows the reported state, not an assumed one]** |
| 9 | Both cards and both stations on camera; run PLANT-02's pump | "Commands go to one station only. I'll run PLANT-02's pump. PLANT-02's pump runs and its card updates; PLANT-01 doesn't change at all, on the card or on the bench." | **[Gateway relays commands to the intended node; a command to one node doesn't change the other]** |
| 10 | PLANT-02: "Back to auto" | "Back to auto gives control back to the sensors. The card confirms auto once PLANT-02 reports it." | **[Back-to-auto command]** |
| 11 | Settings form on PLANT-01: change the threshold and dose time, save | "The settings form saves the threshold and dose time and sends them to the station, which reports the new values in its next reading. The form rejects values outside the safe range." | **[Change automatic settings; validation]** |
| 12 | MQTT test client (Evan's screen) | "In AWS IoT Core you can see telemetry arriving from both stations, and the commands we just sent on each station's own command topic." | **[AWS IoT Core: telemetry and commands]** |
| 13 | DynamoDB Readings, filter by PLANT-01 then PLANT-02 | "An IoT rule stores every message in DynamoDB. The partition key is the device ID from the topic, so every record says which station it came from." | **[IoT rule stores readings per device in DynamoDB]** |
| 14 | Log out; open `/api/devices` in the address bar, or DevTools showing a 401 | "Protected actions are enforced by the API, not just hidden in the page. Without a token, the API answers 401." | **[Protected actions need authentication]** |
| 15 | Log back in; turn the hotspot off (or stop a station) and send a command | "When something is down, the page says so: here the command can't be confirmed, and the card shows the station as offline instead of pretending it worked." Show the error message. | **[Clear feedback when data can't load or a command can't be sent]** |
| 16 | Unplug PLANT-02 30 s, plug back; turn the hotspot off 1 min, back on; reset the gateway. Gateway Serial Monitor + dashboard | "The gateway reconnects on its own: the station comes back over BLE, Wi-Fi and MQTT come back, and readings resume without touching the stations." (Cut the waiting.) | **[Reconnect after BLE, Wi-Fi and MQTT drops]** |
| 17 | Browser device toolbar: phone width, tablet width | "The site is mobile first; here is the dashboard on a phone and a tablet." | **[Responsive design]** |
| 18 | Assistant page: ask about PLANT-01 (e.g. "When was PLANT-01 last watered?"), then PLANT-02 (e.g. "Is PLANT-02 drier than its threshold?"), then one the data can't answer (e.g. "Will it rain tomorrow?" or "What species is PLANT-02?") | "The assistant loads your stations and their recent readings first, then asks Claude with that data. Each answer names the station and uses its numbers, and when the data can't answer, it says so. It can't change anything: changes go through the dashboard." | **[AI assistant (+5): both devices, an unanswerable question, read-only]** |

## Part 2: code walkthrough (about 7–10 minutes)

| # | On screen | Say | Covers |
|---|---|---|---|
| 19 | `docs/interfaces.md` | "Everything hangs off these agreed formats: the BLE service and characteristics, the telemetry and command JSON, and the MQTT topics." | **[Repository, shared interfaces]** |
| 20 | `station/config.h`, then `station/station.ino`: the reading timer and the auto state machine | "Each station's ID is set here and used as its BLE name and in every reading. The loop never blocks. In auto, the station goes Watching, Dosing, Soaking, based on the soil reading and the threshold." TODO(merge): match function names in the merged firmware. | **[Periodic sensing, automatic control, node IDs]** |
| 21 | `station.ino`: command handler and safety checks | "Commands arrive as JSON on the command characteristic. A pump command switches to manual; mode auto is back to auto. Safety limits apply in both modes: low water stops the pump, and a run never exceeds fifteen seconds. After any change the station reports right away." | **[Manual control, back to auto, safety, report after change]** |
| 22 | `gateway/gateway.ino`: `ScanCallbacks::onResult`, `connectToStation`, `notifyCB` + `publishReading` | "The gateway connects to up to two stations that advertise our service and a PLANT name. Notifications go into a queue, and loop publishes them to the station's telemetry topic." | **[Gateway gets data from both nodes]** |
| 23 | `gateway.ino`: `onMqttMessage` | "This is the routing. The gateway takes the station ID out of the command topic, finds that one connection, and writes the command only there. If that station isn't connected, the command is dropped, never sent to the other one." | **[Command routing to the intended node]** |
| 24 | `gateway.ino`: `ensureWiFi`, `ensureMqtt`, `ClientCallbacks::onDisconnect` | "Wi-Fi and MQTT retry every five seconds without blocking, MQTT resubscribes after reconnecting, and a lost station frees its slot and scanning starts again." | **[Reconnects]** |
| 25 | `cloud/middleware/auth.js`, `cloud/routes/users.js` | "Passwords are hashed with bcrypt. Logging in returns a JWT; this middleware checks it on every protected route and answers 401 otherwise." | **[Authentication]** |
| 26 | `cloud/routes/devices.js`: the command and settings routes | "The command endpoint checks the token, that this user owns the station, and that the command is valid, then publishes it to that station's IoT topic and answers 202, or 502 if AWS IoT fails. Settings are validated, saved in MongoDB and sent the same way." | **[Command endpoint validates node and command, publishes to its topic]** |
| 27 | `cloud/models/reading.js` and the IoT rule SQL in `aws/evan-aws.sh` | "Readings are read from DynamoDB newest first; the rule adds the device ID and timestamp." | **[AWS stores node data; endpoints read it]** |
| 28 | `cloud/public/js/dashboard.js`: the waiting-for-confirmation logic | "After a command, the card shows 'waiting for the station' and keeps polling until a reading newer than the command shows the requested state. That's how the dashboard shows the reported state, not an assumed one." | **[Reported state after commands]** |
| 29 | `cloud/routes/assistant.js` (TODO(merge): confirm name) | "The assistant loads the user's devices and recent readings first, sends them to Claude as JSON with the question, and tells it to name the device and say when the data can't answer. It never sends commands." | **[AI assistant: LLM named, how data is supplied]** |
| 30 | `.github/workflows/deploy.yml`, `docs/api.md`, README | "Merging to main deploys to Lambda through GitHub OIDC, with no AWS keys stored. Every endpoint is documented in docs/api.md, and the README has setup for each part." | **[Repository, README, API docs]** |
| 31 | Team on camera or the dashboard | "That's Smart Irrigation: two stations, automatic and manual control, per-station commands through AWS IoT, and an assistant that answers from real data. Thanks for watching." | |

## After recording

- [ ] Watch it once: 15–20 minutes, user experience then code, each requirement said aloud, no secrets on screen.
- [ ] Upload to YouTube as **Unlisted**, check that it plays in a private window, and put the link in the README and the report (TODO: demo video link).
