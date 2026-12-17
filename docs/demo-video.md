# Implementation demo video: script (18:30)

The video goes through the project requirements in rubric order, one section each. Every section opens with a requirement slide (what the spec asks, how we meet it, and the slide that shows it), then the code, then the live proof. Each person records their own clips separately at their own desk, and the clips are joined in time order. Rafael does every live part, with the hardware on his desk. Directions are in (parentheses). No AWS console is shown: the gateway log and History show the AWS path.

Slides: Implementation demo deck (42 slides, https://claude.ai/artifact/T5AMSEW7zMD5edVHatbLzd). Editable copies: `Demo video slides.pptx` and one `<Name> - video scripts.docx` per person, in the team's `video-materials` folder. Someone has to join the clips into one file before uploading.

- **Peter's clips:** 0:55–3:20 (slides 3–8)
- **Evan's clips:** 4:35–6:10 (slides 11–14); 6:50–8:35 (slides 16–20); 14:20–14:55 (slides 33–34)
- **Rafael's clips:** 0:00–0:55 (slides 1–2); 3:20–4:35 (slides 9–10); 6:10–6:50 (slide 15); 8:35–14:20 (slides 21–32); 14:55–18:30 (slides 35–42)

**Before recording:** both nodes on wall power and in auto, both fan LEDs off; gateway on the phone hotspot with `FAKE_READINGS 0` and its Serial Monitor at 115200 visible; the recording laptop on a different network from that hotspot; dashboard logged in as `demo`; a camera window on both nodes. If the rooms are at or above the 26 °C limit (on Dec 16 afternoon both were about 27 °C, so both fans were on), either wait until they are below 25 °C or raise the temperature limit on both cards (for example to 30) and say so at 3:45. Never show `secrets.h`, `.env`, or any password. Flash the gateway with the current `gateway/gateway.ino` first: older builds print `connecting to Wi-Fi <name>` when it reconnects at 14:55, which would put the hotspot's name on screen.

## Introduction

**0:00–0:25 · Rafael · slide 1 “Two-Room Smart Ventilation”**

Hi, I’m Rafael, and with Peter and Evan this is Two-Room Smart Ventilation: two rooms that ventilate themselves, and a website to watch and control them. This video goes through the project requirements one at a time: for each one, what the spec asks, how we built it, and the proof, on the real hardware and the live site.

**0:25–0:55 · Rafael · slide 2 “One section per requirement.”**

Here are the ten sections, in rubric order: the nodes, the gateway, AWS IoT, the backend, accounts, the dashboard, reconnecting, the pages, the repository, and the assistant for extra credit. Each one opens with a table of what the spec asks, how we meet it, and the slide where you’ll see it. Peter starts with the nodes.

## Requirement 1: Sensor nodes and automatic control (4 points · Peter · live: Rafael)

**0:55–1:15 · Peter · slide 3 “Sensor nodes and automatic control”**

| The spec asks | How we meet it | Shown |
|---|---|---|
| Reads its sensor periodically | A DHT11 gives temperature and humidity every 5 s; a failed read is retried without blocking the loop | Code · slide 8 / Live · slide 10 |
| Identifies itself in what it sends | One line in config.h sets PLANT-01 or PLANT-02: the Bluetooth name and the id in every reading | Code · slide 7 |
| Automatic control from its readings | Fan on at tempMax or humMax; off only 1 °C and 5 % below both. Defaults 26 °C and 60 % | Code · slide 6 / Live · slide 10 |
| Shows its output state | Two outputs: the fan LED is the fan, and the status LED lights in manual mode | Code · slide 5 / Live · slide 9 |
| Takes commands; Auto restores sensor control | Mode, fan and limit commands arrive over a BLE write; Auto hands the room back to its rule at once | Code · slide 8 / Live · slide 28 |

Each node has one DHT11 sensor, which measures both temperature and humidity.

Requirement one: sensor nodes and automatic control. Each node has to read its sensor periodically, identify itself, control its output from its readings, show that output, and take commands, with Auto restoring sensor control. This table is how our nodes do each one.

**1:15–1:35 · Peter · slide 4 “The room nodes.”**

I built the two room nodes. They’re nRF52840 boards programmed in Arduino C++ with the Adafruit nRF52 core, using its Bluefruit library for Bluetooth Low Energy and the Adafruit DHT library for the sensor. Three things matter most: the decision is made on the node, so a room keeps working without the cloud; the loop never blocks, so commands are handled at once; and one sketch serves both rooms.

**1:35–2:00 · Peter · slide 5 “The node circuit.”**

The circuit. The DHT11’s data pin is on pad 002, Arduino pin 18. It’s powered from a pin driven high, because the clone’s VCC pad gives no power. The fan LED is on pad 006 and the status LED on pad 011, each through a 220 to 330 ohm resistor. All of these pins are named in config.h.

**2:00–2:25 · Peter · slide 6 “One rule, with a margin.”**

The automatic rule. The fan goes on when the temperature or the humidity reaches its limit, and off only when both are back below by a margin: one degree and five percent. That margin matters: without it the fan would flick on and off around one value. With no good reading, the fan goes off, to be safe, and in manual mode the rule pauses.

**2:25–2:45 · Peter · slide 7 “One sketch, two rooms.”**

Both rooms run one sketch. In config.h this one line, ROOM, picks the device ID, which is also the Bluetooth name and the id in every reading. The loop calls four functions and never blocks: it applies a saved command, samples every five seconds, and reports at once after any change.

**2:45–3:20 · Peter · slide 8 “Read, decide, report.”**

Here’s where it’s implemented. sampleIfDue reads the sensor every five seconds. A failed read is tried again, up to three tries in all, and the last good values bridge a short gap of about thirty seconds before the node reports null. Then autoControl applies the rule: tooHigh turns the fan on, allClear turns it off, and in between nothing changes. Commands arrive over Bluetooth in onCommand, which only saves them; the loop applies them in handleCommand. Rafael shows it on the hardware next.

**3:20–3:45 · Rafael · slide 9 “Two rooms, two identical nodes.”**

These are our two room nodes, here on camera. Room 1 is device PLANT-01 and Room 2 is PLANT-02, each with its own ID. Both are the same circuit: a DHT11 that measures temperature and humidity, an LED that stands in for the room’s fan, and a status LED that lights in manual mode. The PLANT names come from our first version, an irrigation project; AWS was already set up, so we kept the IDs. That’s the requirement for two sensor nodes with unique IDs.

**3:45–4:35 · Rafael · slide 10 “Breathe on Room 1. Only Room 1 reacts.”**

Automatic control runs on each node. Both rooms are in auto, and both fans are off. I breathe on Room 1’s sensor. Its humidity passes sixty percent within seconds and its fan LED turns on, and in the gateway’s log PLANT-01 now reports fan one. Room 2 still reports fan zero, because its own readings haven’t changed. The fan turns off only once the room is back below both limits by a margin, here fifty-five percent humidity, so I’ll keep going while it clears. Each node reads its sensor every five seconds and decides for its own room. That’s automatic control from sensor readings. (The numbers in the code box are an example; read the real ones from the screen.)

## Requirement 2: BLE communication and gateway (4 points · Evan · live: Rafael)

**4:35–4:50 · Evan · slide 11 “BLE communication and gateway”**

| The spec asks | How we meet it | Shown |
|---|---|---|
| The gateway receives data from both nodes | The ESP32 is the BLE central and holds both connections at once: “stations=2” in its log | Code · slide 13 / Live · slide 15 |
| Publishes each node’s readings, mode and output as JSON | Each node’s JSON (id, temp, hum, mode, fan, limits) is published unchanged to that node’s topic | Code · slide 17 / Live · slide 15 |
| Relays each cloud command to the right node | The ID comes from the command topic; findStation() picks that one BLE connection and writes to it | Code · slide 14 |
| A command to one node must not change another | A command for an unknown or disconnected ID is dropped and logged, never sent to the other room | Code · slide 14 / Live · slide 28 |

Gateway board: a classic ESP32 DevKit (ESP32-WROOM-32), in the ESP32-S3’s role as BLE central and Wi-Fi/MQTT client.

Requirement two: BLE and the gateway. The gateway has to receive data from both nodes, publish their readings, mode and output as JSON, and relay each command to the right node, without touching the other one. Our gateway is a classic ESP32 doing the ESP32-S3’s job.

**4:50–5:15 · Evan · slide 12 “The gateway and AWS.”**

I built the gateway and the AWS side. The gateway is an ESP32, programmed in Arduino C++ with NimBLE-Arduino for Bluetooth, PubSubClient for MQTT and ArduinoJson. In AWS: IoT Core, an IoT rule, DynamoDB, Lambda and API Gateway, all created by setup scripts in the repository, and GitHub Actions for deploys. What matters: every message is encrypted with the gateway’s own certificate, a command reaches exactly one node, and everything recovers on its own.

**5:15–5:35 · Evan · slide 13 “The architecture.”**

The architecture. Both nodes connect to the gateway over Bluetooth. The gateway talks to AWS IoT Core over MQTT with TLS, on port 8883. An IoT rule stores each reading in DynamoDB. The website and its API run in one Lambda function behind API Gateway; it reads the readings and publishes commands back.

**5:35–6:10 · Evan · slide 14 “How a command reaches one node.”**

This is how a command reaches exactly one node. The website calls the API, which publishes to that node’s command topic: the ID is in the topic, not in the payload. In onMqttMessage the gateway takes the ID out of the topic, findStation returns that one connection, and the command is written to it only. A command for a node that isn’t connected is dropped and logged, never sent to the other room.

**6:10–6:50 · Rafael · slide 15 “Both rooms, through one gateway, into AWS.”**

This is the gateway, an ESP32, and its log. It’s connected to both nodes over Bluetooth Low Energy, and to AWS IoT Core over MQTT with TLS, using its own certificate. The status line shows Wi-Fi ok, MQTT ok and both stations, and every five seconds it publishes each room’s reading to that room’s own topic. In AWS, an IoT rule stores every reading in DynamoDB, keyed by device ID; the History chart reads them back later. (When Room 1’s LED goes off, say: “And there, Room 1’s fan turned itself off.”)

## Requirement 3: AWS IoT communication (4 points · Evan)

**6:50–7:05 · Evan · slide 16 “AWS IoT communication”**

| The spec asks | How we meet it | Shown |
|---|---|---|
| MQTT over TLS to AWS IoT Core | Port 8883, checked against Amazon’s root CA; the gateway signs in with its own certificate and key | Code · slide 18 |
| Telemetry to AWS | irrigation/{id}/telemetry: a reading every 5 s, and at once after any change | Code · slide 17 / Live · slide 15 |
| Commands from AWS | Subscribes to irrigation/+/command, and again after every reconnect | Code · slide 17 / Code · slide 34 |
| Identifiable topics for each node | The device ID is the topic’s second level, for data and for commands | Code · slide 17 |

Requirement three: AWS IoT. The gateway has to talk to AWS IoT Core with MQTT over TLS, send telemetry, receive commands, and use topics that identify each node.

**7:05–7:30 · Evan · slide 17 “Two topics per node.”**

Two topics per node. The gateway publishes each reading, unchanged, to irrigation slash ID slash telemetry. It subscribes to irrigation slash plus slash command, so it hears the commands for every node. Here is a real reading: the ID, temperature, humidity, mode, fan state and limits.

**7:30–7:55 · Evan · slide 18 “Signed in with its own certificate.”**

Here’s the TLS part. In setup, the gateway loads Amazon’s root CA, so it knows it’s talking to AWS, and its own certificate and private key, so AWS knows it’s our gateway. MQTT runs over that on port 8883. Each reading goes to its own node’s topic, built from the id in the JSON, and bad IDs are skipped. The certificates live in secrets.h, which git ignores.

## Requirement 4: Cloud backend and APIs (3 points · Evan · Rafael)

**7:55–8:10 · Evan · slide 19 “Cloud backend and APIs”**

| The spec asks | How we meet it | Shown |
|---|---|---|
| An IoT rule routes readings to DynamoDB | Rule irrigation_telemetry stores every reading in the table Readings | Code · slide 20 |
| Each record identifies its node | Partition key deviceId (taken from the topic), sort key ts | Code · slide 20 |
| API Gateway and Lambda serve data and commands | One Express app in Lambda behind API Gateway: 9 endpoints | Code · slide 21 |
| The command endpoint validates node and command, then publishes | Owner check, then only mode or fan commands pass; published to irrigation/{id}/command | Code · slide 21 |
| Endpoints are documented | docs/api.md: parameters, responses and errors for every endpoint | Code · slide 21 |

Requirement four: the cloud backend. An IoT rule has to store every reading in DynamoDB, labelled with its node, and API Gateway and Lambda have to serve the data and the commands, with the command endpoint validating what it sends. I’ll cover storage, then Rafael covers the API.

**8:10–8:35 · Evan · slide 20 “Every reading, stored by room.”**

Storage. The rule’s SQL selects every field and adds the device ID from the topic and a timestamp. The partition key is the device ID and the sort key is the time, so the API gets a room’s newest readings with one query, in latest().

**8:35–9:15 · Rafael · slide 21 “Nine endpoints, one Lambda.”**

The API is one Express app running in Lambda behind API Gateway, with nine endpoints. Every one but sign-up and login needs a token. The command endpoint does four checks in order: the token, the room belongs to you, the command is exactly a mode or a fan command, and then it publishes to that node’s topic and answers 202. All of it is documented in docs/api.md, with parameters, responses and errors.

## Requirement 5: Accounts and device registration (3 points · Rafael)

**9:15–9:30 · Rafael · slide 22 “Accounts and device registration”**

| The spec asks | How we meet it | Shown |
|---|---|---|
| Create an account, log in, log out | Register and login pages; bcrypt-hashed passwords; a 24-hour token; Log out in the menu | Live · slide 23 / Code · slide 24 |
| Unique device IDs; add nodes to an account | POST /api/devices; each ID belongs to one account, so a second claim is “already registered” | Live · slide 23 |
| View each node separately | One dashboard card per registered room | Live · slide 27 |
| Only logged-in users add nodes, change settings or send commands, enforced by the API | auth.js on every protected route: no token, 401. findOwnedDevice(): another user’s room, 404 | Code · slide 24 / Live · slide 30 |

Requirement five: accounts and devices. Users create an account, log in and log out, add nodes by their unique IDs, and only logged-in owners can change anything, enforced in the API, not just the page.

**9:30–10:10 · Rafael · slide 23 “Create an account. Log in. Own your rooms.”**

This is the website. You create an account; the server stores only a bcrypt hash of the password. Logging in returns a token that the page sends with every request, and it expires after twenty-four hours. Each node belongs to one account: when this new account tries to add PLANT-01, the server answers that it’s already registered. So I log out with the Log out button, which takes me back to the login page, and log in as our demo account, which added both rooms with this same form. (Use an untaken username and a password of 8+ characters; show the password-mismatch message once.)

**10:10–10:40 · Rafael · slide 24 “Log in once, then every request carries a token.”**

Accounts. Registering hashes the password with bcrypt. Logging in returns a token, which the page sends in the X-Auth header. auth.js checks it on every protected route and answers 401 without it. findOwnedDevice checks that the room belongs to the logged-in user before any read, command or setting.

**10:40–10:55 · Rafael · slide 25 “Hardened before the final deploy.”**

We also hardened the site before the final deploy. Logins and sign-ups accept only plain strings, which closed a database injection, and they’re limited to twenty per fifteen minutes. Every failed login gets the same answer. Tokens expire after twenty-four hours and must use HS256. Responses carry strict security headers, request bodies are capped at ten kilobytes, and errors don’t leak details.

## Requirement 6: Dashboard and device controls (4 points · Rafael)

**10:55–11:10 · Rafael · slide 26 “Dashboard and device controls”**

| The spec asks | How we meet it | Shown |
|---|---|---|
| Each node separately: latest readings, mode, output, last update | One card per room, refreshed every 5 s, with the time of the node’s last reading | Live · slide 27 |
| Change the automatic settings | Each room’s tempMax and humMax dials; saved and sent to that node only | Live · slide 29 |
| Switch auto and manual; send commands | Auto, Manual, Fan on and Fan off on each card | Live · slide 28 |
| Show the reported state, not an assumed one | “Sent, waiting…” until a newer reading from the node confirms the change | Live · slide 28 / Code · slide 32 |
| Clear feedback when data or a command fails | No confirmation in 20 s, no reading for 30 s, logged out (401), wrong password | Live · slide 30 |

Requirement six: the dashboard. Each node separately, with readings, mode, output and last update; settings, modes and commands per room; the node’s reported state after a command; and clear errors when something fails.

**11:10–11:35 · Rafael · slide 27 “One card per room, from what the node reports.”**

The dashboard has one card per room, updated every five seconds. Each card shows the temperature, humidity, mode, fan state, the automatic rule and the time of the last update. Everything on it is what the node itself reported.

**11:35–12:20 · Rafael · slide 28 “Sent, then confirmed by the node.”**

Manual control. I switch Room 1 to manual and turn its fan on. The card says the command was sent and waits for PLANT-01 to confirm; it changes only when a new reading shows the new state. Here it is confirmed, and the gateway’s log shows the command went to PLANT-01 only. On the node, the fan LED and the status LED are lit, and Room 2 hasn’t changed. I turn Room 2’s fan on, then Room 1’s off: Room 2 stays on. A command for one room never changes the other. Auto hands each room back to its sensor.

**12:20–12:55 · Rafael · slide 29 “Each room has its own limits, and a history.”**

Each room has its own limits. I turn Room 2’s humidity dial below its current humidity and save. Once the node confirms, its fan turns on, and Room 1 doesn’t change. Then I set it back. History shows the last ten minutes or the last hour: the readings, the limit at each moment as a dashed line, and when the fan was on, shaded. (Rehearse the dial on Room 2 once; it was tested on Room 1.)

**12:55–13:30 · Rafael · slide 30 “When something fails, the page says so.”**

Errors are clear. If I unplug Room 2 and send a command, after twenty seconds the card says PLANT-02 hasn’t confirmed and may be offline, and it keeps the last reported state. After thirty seconds without readings the card is marked offline. Plugged back in, the gateway finds it again by itself. And protection is in the API: a request for my devices from a private window, with no login, gets a 401. (Rehearse the unplug once; it hasn’t been run.)

**13:30–13:50 · Rafael · slide 31 “The card shows what the node reports.”**

The page shows reported state, never assumed state. A command answers 202 with the time it was sent. The page then polls every two seconds for a reading newer than that time with the expected state, and after twenty seconds without one it reports the failure.

**13:50–14:20 · Rafael · slide 32 “Confirm on the node’s word.”**

Here’s where that’s implemented. In dashboard.js, checkPending asks for the room’s last ten readings and confirms only if one is newer than sentAt and matches what the command expected. Otherwise, after the timeout, it says the gateway or the node may be offline, and the card keeps the last reported state. Below it, auth.js: no X-Auth header means a 401, and the token must be HS256 and not expired. req.username is what every route uses to check who owns a room.

## Requirement 7: Reconnecting after BLE, Wi-Fi or MQTT loss (part of 1–3 · Evan · live: Rafael)

**14:20–14:30 · Evan · slide 33 “Reconnecting after BLE, Wi-Fi or MQTT loss”**

| The spec asks | How we meet it | Shown |
|---|---|---|
| Reconnect after a Wi-Fi or MQTT loss | ensureWiFi() and ensureMqtt() retry every 5 s, then subscribe again | Code · slide 34 / Live · slide 35 |
| Reconnect after a BLE loss | onDisconnect() frees the node’s slot and scanning finds it again | Code · slide 34 / Live · slide 30 |
| Resume communication | Readings are published again; meanwhile each room keeps its automatic rule | Live · slide 35 |

Requirement: reconnecting. After a Bluetooth, Wi-Fi or MQTT drop, the system has to reconnect and resume on its own. Here’s how, then Rafael shows it live.

**14:30–14:55 · Evan · slide 34 “When a link drops, it comes back by itself.”**

Reconnection. ensureWiFi and ensureMqtt run on every pass of the loop and retry every five seconds; only the secure connection to AWS itself makes the loop wait. ensureMqtt subscribes again after each reconnect. When a node drops, onDisconnect frees its slot and scanning starts again. Rafael shows it live.

**14:55–15:40 · Rafael · slide 35 “Turn the hotspot off. Then back on.”**

Now I turn off the phone hotspot the gateway uses. The log shows Wi-Fi down, then MQTT down, and it retries every five seconds. Both nodes stay connected over Bluetooth and keep controlling their rooms, because that doesn’t need the cloud. I turn the hotspot back on: the gateway reconnects to Wi-Fi and to AWS IoT, subscribes to the command topics again, and readings are published again. That’s reconnection after a Wi-Fi and MQTT loss. (Your laptop must not be on this hotspot, or the recording drops. Rehearse it once.)

## Requirement 8: Project pages and responsive design (1 point · Rafael)

**15:40–15:50 · Rafael · slide 36 “Project pages and responsive design”**

| The spec asks | How we meet it | Shown |
|---|---|---|
| Navigation | A menu on every page: the site name (links to the home page), Dashboard, Assistant, References, Log in or Log out | Live · slide 37 |
| Home: the application, sensors, outputs, what is automatic, how the parts connect | Home page sections, with the architecture from nodes to the website | Live · slide 37 |
| Every team member and what they built | The Team section on the home page | Live · slide 37 |
| References with links | References page: libraries, APIs, services and how we used AI tools | Live · slide 37 |
| Responsive on desktop, tablet and phone | Mobile first, with breakpoints at 600 px and 992 px | Live · slide 37 |

Requirement eight: the pages. Navigation, the project and team, the references, and a layout that works on a phone.

**15:50–16:20 · Rafael · slide 37 “The website.”**

The home page explains the project, the sensors and outputs, what’s automatic, the architecture and the team, and the references page lists every library and service and how we used AI tools. The site is mobile first: here it is live at phone width, and at tablet width, with the same dashboard and menu. (Open Chrome’s device toolbar, ⌘⌥I then ⌘⇧M, and switch between iPhone and iPad; or narrow the window.)

## Requirement 9: Repository, README and code quality (3 points · Rafael)

**16:20–16:50 · Rafael · slide 38 “Repository, README and code quality”**

| The spec asks | How we meet it | Shown |
|---|---|---|
| All source code, in one repository | station/ (nodes), gateway/, cloud/ (API and website), aws/ (setup scripts) | The repo, on screen |
| README with setup and API instructions | README.md: setup for every part, links, demo login; docs/api.md for every endpoint | The repo, on screen |
| Meaningful comments, above all device control and command routing | For example autoControl(), onMqttMessage() and buildCommand() | The repo, on screen |
| No passwords, keys or certificates in the repository | .gitignore keeps out secrets.h, .env and the certificates; example files take their place | The repo, on screen |
| AI tools documented | The report and the References page say how we used Claude | The repo, on screen |

Requirement nine: the repository. Here it is. Everything we wrote is in one repository: the nodes, the gateway, the cloud app and the AWS setup scripts. The README has setup steps for every part, the links and the demo login, and docs/api.md documents every endpoint. Functions are commented, especially device control and command routing, like autoControl and onMqttMessage. No passwords, keys or certificates are committed: git ignores them, and example files show the format. The report and the References page say how we used AI tools. (Show the repository: README, docs/api.md, one commented function, .gitignore. Never open secrets.h or .env.)

## Requirement 10: AI device assistant (+5 extra credit · Rafael)

**16:50–17:00 · Rafael · slide 39 “AI device assistant”**

| The spec asks | How we meet it | Shown |
|---|---|---|
| Gets real readings and states before asking the LLM | Rooms from MongoDB and their last 20 readings from DynamoDB, before Claude is called | Code · slide 41 |
| Names the device and uses its data; says when it can’t answer | “Which room is warmer?” quotes both rooms; CO₂ and last month: “no data” | Live · slide 40 |
| Read only | Claude gets no tools; changes still go through the logged-in controls | Code · slide 41 |
| Documented: the LLM and how data reaches it | README and report section 2.9: Claude (claude-opus-5-5), data in labelled blocks | Code · slide 41 |

And the extra credit: the AI device assistant. It has to use real data, name the device, say when the data can’t answer, and stay read only.

**17:00–17:45 · Rafael · slide 40 “Ask about your rooms.”**

The assistant is our extra credit. It loads my rooms and their latest readings first, then asks Claude. Which room is warmer? It names both rooms and quotes their numbers. What’s the carbon dioxide level in Room 2? It says there’s no such measurement. What was Room 1’s temperature last month? It says the data doesn’t cover that. And anything that isn’t about the rooms or this site, like the capital of France, gets a polite refusal. It’s read only: it can’t switch a fan. (Use the suggestion button for the first question and type the others; each answer takes a few seconds, so talk while it loads.)

**17:45–18:10 · Rafael · slide 41 “Data first, then Claude.”**

In routes/assistant.js, deviceContext and roomContext gather the data first: the rooms from MongoDB and their last twenty readings from DynamoDB. The system prompt tells Claude to answer only from that data, to say so when it can’t, and to refuse anything off topic. Claude gets no tools, so it can’t send commands. The reply names the model that answered, because a fallback model is allowed.

## Close

**18:10–18:30 · Rafael · slide 42 “What we tested on the real hardware.”**

Finally, what we tested on the real hardware: per-node commands, back to auto, thresholds, the automatic rule, thirty-five minutes of readings with none empty, both rooms staying connected with the hotspot off, and the assistant. That’s every requirement, in the code and live. That’s Two-Room Smart Ventilation. Thanks for watching.

---

**Not rehearsed yet:** the unplug test (12:55), the hotspot reconnect (14:55), and the dial on Room 2 (12:20). Run each once before recording.

**What this version does not show:** the AWS console (the IoT MQTT test client, the DynamoDB table, the Lambda function). The cloud path is shown through the gateway's log (`published irrigation/<id>/telemetry …`, `command → PLANT-0x sent`), the History graph, which reads the stored readings back from DynamoDB, and Evan's slides in requirements 2, 3, 4 and 7.
