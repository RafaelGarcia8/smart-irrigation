# Implementation demo video: script

Two-Room Smart Ventilation · ECE 413 · about 18:00 (limit 20:00). Part 1 ≈ 8½ min user experience, Part 2 ≈ 9½ min code, split by who built what. Each speaker opens Part 2 with their part and technologies, then the key details and why they matter, then where it is implemented.

Slides: Implementation demo deck (32 slides, https://claude.ai/artifact/T5AMSEW7zMD5edVHatbLzd); the narration below is also in each slide's speaker notes. Notes in (parentheses) are directions, not narration.

**Before recording:** both nodes on wall power and in auto; gateway on the hotspot with `FAKE_READINGS 0`; dashboard logged in as `demo`; Room 1 and Room 2 Serial Monitors open; AWS console on Evan's screen in us-east-2 (MQTT test client subscribed to `irrigation/#`, DynamoDB `Readings`). If the rooms are at or above the 26 °C limit (on Dec 16 afternoon both were about 27 °C, so both fans were on; by evening about 24 °C), either wait until they are below 25 °C or raise the temperature limit on both cards (for example to 30) before recording, and say at 1:25 that the limit is set to 30. Never show `secrets.h`, `.env`, the Lambda Configuration tab, the Wi-Fi name or any password.

## Part 1 — The user experience (0:00–8:30)

**0:00–0:25 · Peter · slide “Two-Room Smart Ventilation”**

Hi, we’re Peter, Evan and Rafael, and this is Two-Room Smart Ventilation: two rooms that ventilate themselves, and a website to watch and control them. In the first half we show what a user experiences. In the second half each of us walks through the code of the part we built.

**0:25–0:45 · Peter · slide “What we’ll show, and the requirement each meets.”**

Here is what we’ll show, with the requirement each part meets: the two nodes and their automatic control, the gateway and AWS, reconnecting, accounts, the dashboard with manual and per-room control, limits and history, error feedback, the assistant, and the pages.

**0:45–1:25 · Peter · slide “Two rooms, two identical nodes.”**  
_Requirement: Two sensor nodes, unique IDs_

These are the two room nodes. Room 1 is device PLANT-01 and Room 2 is PLANT-02, each with its own ID. Both are the same circuit: a DHT11 that measures temperature and humidity, an LED that stands in for the room’s fan, and a status LED that lights in manual mode. The PLANT names come from our first version, an irrigation project; AWS was already set up, so we kept the IDs. That’s the requirement for two sensor nodes with unique IDs.

**1:25–2:40 · Peter · slide “Breathe on Room 1. Only Room 1 reacts.”**  
_Requirement: Sensor nodes and automatic control_

Automatic control runs on the node itself. Both rooms are in auto, and both fans are off. I breathe on Room 1’s sensor. Its humidity passes sixty percent within seconds, the fan LED turns on, and the Serial Monitor prints fan ON. Room 2 stays off, because its own readings haven’t changed. … The fan turns off only once the room is back below both limits by a margin, here fifty-five percent humidity. There: fan OFF. Each node reads its sensor every five seconds and decides for its own room. That’s automatic control from sensor readings. (The reading in the code box is an example; read the real one from the screen.)

**2:40–3:30 · Evan · slide “Both rooms, through one gateway, into AWS.”**  
_Requirement: BLE + gateway; AWS IoT MQTT/TLS; cloud storage_

This is the gateway, an ESP32. It’s connected to both nodes over Bluetooth Low Energy, and to AWS IoT Core over MQTT with TLS. Its status line shows Wi-Fi ok, MQTT ok and both stations. In the AWS IoT MQTT test client, readings from both rooms arrive every five seconds. When Rafael presses Fan on for Room 2, the command appears on PLANT-02’s command topic only, and the gateway’s log shows it was written to PLANT-02. An IoT rule stores every reading in DynamoDB, one item per reading, keyed by device ID. (Record the AWS console on Evan’s screen, region us-east-2; never open the Lambda’s Configuration tab.)

**3:30–4:15 · Evan · slide “Turn the hotspot off. Then back on.”**  
_Requirement: Gateway reconnection_

Now I turn off the hotspot the gateway uses. The log shows Wi-Fi down, then MQTT down, and it retries every five seconds. Both nodes stay connected over Bluetooth and keep controlling their rooms, because that doesn’t need the cloud. I turn the hotspot back on: the gateway reconnects to Wi-Fi and to AWS IoT, subscribes to the command topics again, and readings resume. That’s reconnection after a Wi-Fi and MQTT loss. (Rehearse the reconnect once; it hasn’t been timed.)

**4:15–4:50 · Rafael · slide “Create an account. Log in. Own your rooms.”**  
_Requirement: Accounts and device registration_

This is the website. You create an account; the server stores only a bcrypt hash of the password. Logging in returns a token that the page sends with every request, and it expires after twenty-four hours. Each node belongs to one account: when this new account tries to add PLANT-01, the server answers that it’s already registered. So I log in as our demo account, which owns both rooms. (On screen: create a new account, showing the password-mismatch message once; log in; Add a room with PLANT-01 → “That station is already registered”; log out; log in as demo. Both IDs belong to demo and the API has no delete endpoint. Pick a username that isn’t taken and a password of 8 or more characters.)

**4:50–5:15 · Rafael · slide “One card per room, from what the node reports.”**  
_Requirement: Dashboard, reported state_

The dashboard has one card per room, updated every five seconds. Each card shows the temperature, humidity, mode, fan state, the automatic rule and the time of the last update. Everything on it is what the node itself reported.

**5:15–6:05 · Rafael · slide “Sent, then confirmed by the node.”**  
_Requirement: Manual control; command reaches the intended node_

Manual control. I switch Room 1 to manual and turn its fan on. The card says the command was sent and waits for PLANT-01 to confirm; it changes only when a new reading shows the new state. Here it is confirmed. On the node, the fan LED and the status LED are lit, and Room 2 hasn’t changed. I turn Room 2’s fan on, then Room 1’s off: Room 2 stays on. A command for one room never changes the other. Auto hands each room back to its sensor.

**6:05–6:45 · Rafael · slide “Each room has its own limits, and a history.”**  
_Requirement: Automatic settings per node_

Each room has its own limits. I turn Room 2’s humidity dial below its current humidity and save. Once the node confirms, its fan turns on, and Room 1 doesn’t change. Then I set it back. History shows the last ten minutes or the last hour: the readings, the limit at each moment as a dashed line, and when the fan was on, shaded. (Rehearse the dial on Room 2 once; it was tested on Room 1.)

**6:45–7:20 · Rafael · slide “When something fails, the page says so.”**  
_Requirement: Clear feedback; protected endpoints (401)_

Errors are clear. If I unplug Room 2 and send a command, after twenty seconds the card says PLANT-02 hasn’t confirmed and may be offline, and it keeps the last reported state. After thirty seconds without readings the card is marked offline. Plugged back in, the gateway finds it again by itself. And protection is in the API: logged out, a request for my devices gets a 401. (Rehearse the unplug once; it hasn’t been run.)

**7:20–8:05 · Rafael · slide “Ask about your rooms.”**  
_Requirement: AI assistant (+5)_

The assistant is our extra credit. It loads my rooms and their latest readings first, then asks Claude. Which room is warmer? It names both rooms and quotes their numbers. What’s the carbon dioxide level in Room 2? It says there’s no such measurement. What was Room 1’s temperature last month? It says the data doesn’t cover that. And anything that isn’t about the rooms or this site, like the capital of France, gets a polite refusal. It’s read only: it can’t switch a fan.

**8:05–8:30 · Rafael · slide “The website.”**  
_Requirement: Project pages, references, responsive_

The home page explains the project, the sensors and outputs, what’s automatic, the architecture and the team, and the references page lists every library and service and how we used AI tools. The site is mobile first: here it is at phone width, and at tablet width. Now each of us shows the code behind it.

## Part 2 — How we built it (8:30–18:00)

### Peter: the room nodes (8:30–11:30)

**8:30–8:40 · Peter · slide “How we built it.”**

Part two: how we built it. I’ll start with the nodes, Evan follows with the gateway and AWS, and Rafael finishes with the website.

**8:40–9:10 · Peter · slide “The room nodes.”**

My part is the two room nodes. They’re nRF52840 boards programmed in Arduino C++ with the Adafruit nRF52 core, using its Bluefruit library for Bluetooth Low Energy and the Adafruit DHT library for the sensor. Three things matter most: the decision is made on the node, so a room keeps working without the cloud; the loop never blocks, so commands are handled at once; and one sketch serves both rooms.

**9:10–9:40 · Peter · slide “The node circuit.”**

The circuit. The DHT11’s data pin is on pad 002, Arduino pin 18. It’s powered from a pin driven high, because the clone’s VCC pad gives no power. The fan LED is on pad 006 and the status LED on pad 011, each through a 220 to 330 ohm resistor. All of these pins are named in config.h.

**9:40–10:10 · Peter · slide “One rule, with a margin.”**

The automatic rule. The fan goes on when the temperature or the humidity reaches its limit, and off only when both are back below by a margin: one degree and five percent. That margin matters: without it the fan would flick on and off around one value. With no good reading, the fan goes off, to be safe, and in manual mode the rule pauses.

**10:10–10:40 · Peter · slide “One sketch, two rooms.”**

Both rooms run one sketch. In config.h this one line, ROOM, picks the device ID, which is also the Bluetooth name and the id in every reading. The loop calls four functions and never blocks: it applies a saved command, samples every five seconds, and reports at once after any change.

**10:40–11:30 · Peter · slide “Read, decide, report.”**

Here’s where it’s implemented. sampleIfDue reads the sensor every five seconds. A failed read is tried again, up to three tries in all, and the last good values bridge a short gap of about thirty seconds before the node reports null. Then autoControl applies the rule: tooHigh turns the fan on, allClear turns it off, and in between nothing changes. Commands arrive over Bluetooth in onCommand, which only saves them; the loop applies them in handleCommand. Evan takes it from the gateway.

### Evan: the gateway and AWS (11:30–14:30)

**11:30–12:00 · Evan · slide “The gateway and AWS.”**

My part is the gateway and AWS. The gateway is an ESP32, programmed in Arduino C++ with NimBLE-Arduino for Bluetooth, PubSubClient for MQTT and ArduinoJson. In AWS: IoT Core, an IoT rule, DynamoDB, Lambda and API Gateway, all created by setup scripts in the repository, and GitHub Actions for deploys. What matters: every message is encrypted with the gateway’s own certificate, a command reaches exactly one node, and everything recovers on its own.

**12:00–12:30 · Evan · slide “The architecture.”**

The architecture. Both nodes connect to the gateway over Bluetooth. The gateway talks to AWS IoT Core over MQTT with TLS, on port 8883. An IoT rule stores each reading in DynamoDB. The website and its API run in one Lambda function behind API Gateway; it reads the readings and publishes commands back.

**12:30–12:55 · Evan · slide “Two topics per node.”**

Two topics per node. The gateway publishes each reading, unchanged, to irrigation slash ID slash telemetry. It subscribes to irrigation slash plus slash command, so it hears the commands for every node. Here is a real reading: the ID, temperature, humidity, mode, fan state and limits.

**12:55–13:40 · Evan · slide “How a command reaches one node.”**  
_Requirement: Command routing by device ID_

This is how a command reaches exactly one node. The website calls the API, which publishes to that node’s command topic: the ID is in the topic, not in the payload. In onMqttMessage the gateway takes the ID out of the topic, findStation returns that one connection, and the command is written to it only. A command for a node that isn’t connected is dropped and logged, never sent to the other room.

**13:40–14:05 · Evan · slide “Every reading, stored by room.”**  
_Requirement: AWS stores node data_

Storage. The rule’s SQL selects every field and adds the device ID from the topic and a timestamp. The partition key is the device ID and the sort key is the time, so the API gets a room’s newest readings with one query, in latest().

**14:05–14:30 · Evan · slide “When a link drops, it comes back by itself.”**

Reconnection. ensureWiFi and ensureMqtt run on every pass of the loop and retry every five seconds; only the secure connection to AWS itself makes the loop wait. ensureMqtt subscribes again after each reconnect. When a node drops, onDisconnect frees its slot and scanning starts again. Rafael shows the website code.

### Rafael: the website, API and assistant (14:30–18:00)

**14:30–15:00 · Rafael · slide “The website, API and assistant.”**

My part is the website, the API and the assistant. The API is Express 5 on Node, running in Lambda through serverless-http, with Mongoose and MongoDB Atlas for accounts and rooms, bcryptjs and JSON Web Tokens for logins, and the AWS SDK for DynamoDB and IoT. The pages are plain HTML, CSS and JavaScript, and the assistant uses the Claude API. What matters: the API enforces who can do what, the page shows only confirmed state, and the assistant answers only from real data.

**15:00–15:30 · Rafael · slide “Log in once, then every request carries a token.”**  
_Requirement: Protected actions need authentication_

Accounts. Registering hashes the password with bcrypt. Logging in returns a token, which the page sends in the X-Auth header. auth.js checks it on every protected route and answers 401 without it. findOwnedDevice checks that the room belongs to the logged-in user before any read, command or setting.

**15:30–16:05 · Rafael · slide “Hardened before the final deploy.”**

We also hardened the site before the final deploy. Logins and sign-ups accept only plain strings, which closed a database injection, and they’re limited to twenty per fifteen minutes. Every failed login gets the same answer. Tokens expire after twenty-four hours and must use HS256. Responses carry strict security headers, request bodies are capped at ten kilobytes, and errors don’t leak details.

**16:05–16:30 · Rafael · slide “The card shows what the node reports.”**  
_Requirement: Shows the reported, not assumed, state_

The page shows reported state, never assumed state. A command answers 202 with the time it was sent. The page then polls every two seconds for a reading newer than that time with the expected state, and after twenty seconds without one it reports the failure.

**16:30–17:05 · Rafael · slide “Confirm on the node’s word.”**

Here’s where that’s implemented. In dashboard.js, checkPending asks for the room’s last ten readings and confirms only if one is newer than sentAt and matches what the command expected. Otherwise, after the timeout, it says the gateway or the node may be offline, and the card keeps the last reported state. Below it, auth.js: no X-Auth header means a 401, and the token must be HS256 and not expired. req.username is what every route uses to check who owns a room.

**17:05–17:40 · Rafael · slide “Data first, then Claude.”**  
_Requirement: AI assistant: data before the LLM, model named_

In routes/assistant.js, deviceContext and roomContext gather the data first: the rooms from MongoDB and their last twenty readings from DynamoDB. The system prompt tells Claude to answer only from that data, to say so when it can’t, and to refuse anything off topic. Claude gets no tools, so it can’t send commands. The reply names the model that answered, because a fallback model is allowed.

**17:40–18:00 · Rafael · slide “What we tested on the real hardware.”**  
_Requirement: Results; README, API docs, comments_

Finally, what we tested on the real hardware. The README has setup steps for every part, docs/api.md documents every endpoint, and the code is commented throughout. That’s Two-Room Smart Ventilation. Thanks for watching.

---

**Requirement check:** every rubric line is named on screen at least once: nodes and automatic control (1:25), BLE and gateway (2:40), AWS IoT over TLS (2:40, 12:00), cloud backend and storage (2:40, 13:40), accounts and protected actions (4:15, 6:45, 15:00), dashboard with auto/manual and reported state (4:50–6:45, 16:05), pages and responsive design (8:05), repository, README and comments (17:40), AI assistant (7:20, 17:05).

**Not rehearsed yet:** the unplug test (6:45), the hotspot reconnect (3:30), and the dial on Room 2 (6:05). Run each once before recording.
