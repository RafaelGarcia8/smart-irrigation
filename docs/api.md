# API documentation

The Express app in `cloud/` serves the web pages and a JSON API under `/api`.
The application is **two-room smart ventilation**: each room has a node that measures the room and switches its output automatically, and the website shows and controls each room.

**The two rooms have the same hardware:**

| Room | Node | Sensor | Output | In its readings |
|---|---|---|---|---|
| Room 1 | `PLANT-01` | DHT11: temperature and humidity | An LED that stands in for the fan (lit = fan on) | `"out":"fan"`, `temp`, `hum`, `tempMax`, `humMax` |
| Room 2 | `PLANT-02` | the same | the same | the same |

`"fan":1` in a reading means the output is on, and `{"cmd":"fan","on":true}` switches it on.

**Optional node types (not part of the built system).** The API and website never look at the node ID; they follow what each node reports in its readings (see [Reading](#reading)). The node firmware can also be built with a servo vent as its output (it then reports `"out":"vent"`, and `fan` 1/0 means vent open/closed) or with a temperature-only sensor (its readings then have **no** `hum` and **no** `humMax`). The parts of this document marked "optional" describe how the API and the dashboard treat such a node. A reading with no `out` field (stored before the field existed) is treated as a fan.
Accounts and room nodes are stored in MongoDB Atlas (Mongoose). Sensor readings are stored in DynamoDB by the AWS IoT rule; the API only reads them.
Commands and settings go to a node by publishing to its AWS IoT topic `irrigation/<id>/command` (`cloud/lib/iot.js`).

**Names and IDs:** node IDs are `PLANT-01` and `PLANT-02`, and the MQTT topics start with `irrigation/`. Both predate the switch from irrigation to ventilation and were kept so the BLE names, the IoT rule and the Lambda permissions didn't have to change. The room is the node's `name` (for example `Room 1`, `Room 2`). In the API a "station" (in error messages) and a "node" are the same thing.

| Where it runs | Base URL |
|---|---|
| Laptop (`npm run dev`) | `http://localhost:3000/api` |
| AWS Lambda + API Gateway | `https://l2hp5u0wmg.execute-api.us-east-2.amazonaws.com/api` (printed by `aws/evan-aws.sh` and `aws/apply-evan-output.sh`) |

## Summary

| Method | Path | Token | What it does | Success |
|---|---|---|---|---|
| POST | `/api/users` | no | Create an account | 201 |
| POST | `/api/auth` | no | Log in and get a token | 200 |
| GET | `/api/devices` | yes | The user's room nodes, each with its newest reading | 200 |
| POST | `/api/devices` | yes | Register a room node | 201 |
| GET | `/api/devices/:id/readings` | yes | A node's newest readings | 200 |
| POST | `/api/devices/:id/command` | yes | Switch auto/manual, or turn the fan on/off | 202 |
| PUT | `/api/devices/:id` | yes | Rename a room (`name`) | 200 |
| PUT | `/api/devices/:id/settings` | yes | Change the thresholds (`tempMax`, `humMax`) and send them to the node | 200 |
| POST | `/api/assistant` | yes | Ask the AI device assistant about your rooms (read-only) | 200 |

## Conventions

- Request bodies are JSON: send `Content-Type: application/json`. Form-encoded bodies also work.
- **Authentication:** `POST /api/auth` returns a token. Send it on every protected request in the `X-Auth` header. The token is a JWT made with `jwt-simple` that holds the username and is signed with `JWT_SECRET`. The web pages keep it in `localStorage` and remove it on log out.
- **Errors** come back as JSON with one `error` field, for example `{"error": "Station not found"}`.
- **Status codes used:**

| Code | Meaning here |
|---|---|
| 200 | OK, the body is the result |
| 201 | Created |
| 202 | Accepted: the command was handed to AWS IoT; the node hasn't confirmed it yet |
| 400 | Something is wrong with the request (missing or unknown field, value out of range, bad node ID, ID already registered) |
| 401 | No token, a bad token, or a wrong username or password |
| 404 | The node doesn't exist or belongs to another user |
| 500 | Server error (`{"error": "Server error"}`), for example the database can't be reached |
| 502 | AWS IoT refused or couldn't take a command, so it never reached the gateway; or the Claude API failed (assistant) |
| 503 | The assistant isn't configured (no API key, or the key was rejected) |

Every protected route answers 401 in two cases:

| Case | Body |
|---|---|
| No `X-Auth` header | `{"error": "Missing X-Auth header"}` |
| The token can't be decoded with the server's secret | `{"error": "Invalid JWT"}` |

The dashboard logs the user out when it gets either one.

---

## Limits that apply to every request

- A request body over 10 kB gets 413 `{"error": "Request body too large"}`; a body that isn't valid JSON gets 400 `{"error": "The request body is not valid JSON"}`.
- A server error gets 500 `{"error": "Server error"}` with no details; the details go to the server log only.
- Every response carries security headers (`Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Strict-Transport-Security`, `Permissions-Policy`), and `/api/` responses are sent with `Cache-Control: no-store`. No CORS headers are sent, so pages on other sites can't read the API from a browser.
- `POST /api/assistant` allows 20 questions per user per 10 minutes, then answers 429 with `Retry-After`.
- The rate limits are counted in the memory of each running copy of the Lambda function, so they are approximate (see `cloud/lib/security.js`).

## POST /api/users

Creates an account. The password is hashed with bcryptjs (10 salt rounds), and only the hash is stored.

**Body**

| Field | Type | Required |
|---|---|---|
| `username` | string | yes |
| `password` | string | yes |

The register page also checks that the username is 3 or more letters, digits or `_`, that the password is at least 8 characters, and that both password fields match. The API checks the same rules itself: both must be strings, the username 3 to 30 letters, numbers or `_`, the password 8 to 72 characters.

**Responses**

| Code | Body |
|---|---|
| 201 | `Created` (plain text) |
| 400 | `{"error": "Usernames are 3 to 30 letters, numbers or _"}` |
| 400 | `{"error": "Passwords are 8 to 72 characters"}` |
| 429 | `{"error": "Too many requests. Try again in N minute(s)."}` with a `Retry-After` header (more than 20 sign-ups in 15 minutes from one address) |
| 400 | `{"error": "That username is taken"}` |

```bash
curl -i -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{"username":"demo","password":"plants-are-cool"}'
```

## POST /api/auth

Logs in. Returns a token for the `X-Auth` header.

**Body:** `username`, `password` (both strings).

**Responses**

| Code | Body |
|---|---|
| 200 | `{"token": "eyJ0eXAiOiJKV1Qi..."}` |
| 401 | `{"error": "Wrong username or password"}` (the same reply for an unknown username, a wrong password, or a field that isn't a string, so the reply doesn't reveal which usernames exist) |
| 429 | `{"error": "Too many requests. Try again in N minute(s)."}` with a `Retry-After` header (more than 20 login attempts in 15 minutes from one address) |

The token stops working 24 hours after login; a protected route then answers 401 `Invalid JWT` and the pages ask the user to log in again.

```bash
curl -X POST http://localhost:3000/api/auth \
  -H "Content-Type: application/json" \
  -d '{"username":"demo","password":"plants-are-cool"}'
```

## GET /api/devices

The logged-in user's room nodes sorted by ID, each with its newest reading from DynamoDB.

**Headers:** `X-Auth: <token>`

**Response 200:** an array (empty if the user has no nodes).

```json
[
  {
    "deviceId": "PLANT-01",
    "name": "Room 1",
    "tempMax": 26,
    "humMax": 60,
    "latest": {
      "deviceId": "PLANT-01",
      "ts": 1797231251000,
      "id": "PLANT-01",
      "temp": 24,
      "hum": 55,
      "mode": "auto",
      "fan": 0,
      "out": "fan",
      "tempMax": 26,
      "humMax": 60
    }
  },
  {
    "deviceId": "PLANT-02",
    "name": "Room 2",
    "tempMax": 26,
    "humMax": 60,
    "latest": {
      "deviceId": "PLANT-02",
      "ts": 1797231252000,
      "id": "PLANT-02",
      "temp": 27,
      "hum": 48,
      "mode": "auto",
      "fan": 1,
      "out": "fan",
      "tempMax": 26,
      "humMax": 60
    }
  }
]
```

The values are examples of the format, not recorded readings. Optional: a vent node's `latest` would have `"out": "vent"` (`"fan": 1` = vent open), and a temperature-only node's `latest` would have no `hum` and no `humMax`.

| Field | Meaning |
|---|---|
| `deviceId` | Node ID, `PLANT-` and two digits |
| `name` | The room name the user gave it, for example `Room 1` |
| `tempMax` | Saved threshold: in auto mode the output switches on at or above this temperature, °C (default 26) |
| `humMax` | Saved threshold: in auto mode the output switches on at or above this relative humidity, % (default 60). Every device record has it. Optional: for a node with no humidity sensor it is unused; it is never sent to that node unless a client supplies it, and the dashboard and assistant ignore it when `latest` has no `hum`/`humMax` |
| `latest` | The newest reading (see [Reading](#reading)), or `null` if the node hasn't sent one yet |
| `readingsError` | Only present if DynamoDB couldn't be reached: `"Readings are unavailable right now"`. `latest` is then `null`, and the list still loads |

`tempMax`/`humMax` here are what the website saved; `latest.tempMax`/`latest.humMax` are what the node reports it is using. Older documents from the irrigation version may still hold `soilMin`/`doseSec` in MongoDB; they are never returned.

**Responses:** 200, or 401 (see [Conventions](#conventions)).

```bash
curl http://localhost:3000/api/devices -H "X-Auth: $TOKEN"
```

## POST /api/devices

Registers a room node to the logged-in user. IDs are unique across all users, so a node belongs to exactly one account.

**Headers:** `X-Auth: <token>`

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `deviceId` | string | yes | Must match `PLANT-` and two digits, for example `PLANT-01`. It must be the same as the node's `DEVICE_ID` in `station/config.h` |
| `name` | string | no | The room, for example `Room 1`. Defaults to the ID |

**Responses**

| Code | Body |
|---|---|
| 201 | The new node: `{"_id": "…", "deviceId": "PLANT-01", "name": "Room 1", "owner": "demo", "tempMax": 26, "humMax": 60, "__v": 0}` |
| 400 | `{"error": "Station IDs look like PLANT-01"}` |
| 400 | `{"error": "That station is already registered"}` |
| 401 | See [Conventions](#conventions) |

```bash
curl -X POST http://localhost:3000/api/devices \
  -H "X-Auth: $TOKEN" -H "Content-Type: application/json" \
  -d '{"deviceId":"PLANT-01","name":"Room 1"}'
```

## GET /api/devices/:id/readings

A node's newest readings, newest first. Only the node's owner can read them.

**Headers:** `X-Auth: <token>`

**Query parameter:** `limit`, the number of readings (default 1, at most 720, about an hour of readings; the dashboard's History graph asks for 120 or 720).

**Responses**

| Code | Body |
|---|---|
| 200 | An array of [readings](#reading), newest first (empty if there are none yet) |
| 401 | See [Conventions](#conventions) |
| 404 | `{"error": "Station not found"}`: no such node, or it belongs to someone else |
| 500 | `{"error": "Server error"}`: DynamoDB couldn't be reached |

```bash
curl "http://localhost:3000/api/devices/PLANT-01/readings?limit=10" -H "X-Auth: $TOKEN"
```

## POST /api/devices/:id/command

Sends one command to one room node: switch between automatic and manual control, or switch its output (the fan) on or off. Only the node's owner can send it. The commands are the same for both rooms.

**How it reaches exactly one room:** the API publishes the command JSON to the AWS IoT topic `irrigation/<id>/command`. The ESP32 gateway subscribes to `irrigation/+/command`, takes the node ID from the topic, and writes the JSON over BLE only to the connected node with that name. A command to `PLANT-02` (Room 2) never reaches `PLANT-01` (Room 1).

**Headers:** `X-Auth: <token>`

**Path parameter:** `id`, the node ID (`PLANT-` and two digits).

**Body:** exactly one of these. Fields not listed are rejected, and the API rebuilds the command from the checked fields, so nothing else is forwarded.

| Body | What the node does |
|---|---|
| `{"cmd":"mode","mode":"auto"}` | Back to automatic control: re-checks its thresholds at once and sets the fan from the sensor readings |
| `{"cmd":"mode","mode":"manual"}` | Manual control: the fan keeps its current state until a `fan` command |
| `{"cmd":"fan","on":true}` | Turns the fan on and switches to manual |
| `{"cmd":"fan","on":false}` | Turns the fan off and switches to manual |

A `fan` command switches the node to manual: **the node does that itself**; the API sends only the fan command. The fan then stays as commanded until `{"cmd":"mode","mode":"auto"}`. Optional: there is no separate vent command. The API doesn't check which output a node has, so the same `fan` command would open or close an optional vent node's vent, and the dashboard only changes the button wording ("Open vent" / "Close vent") when a node's readings say `"out":"vent"`.

Thresholds aren't sent here: use [PUT /api/devices/:id/settings](#put-apidevicesidsettings).

**Response 202:** AWS IoT accepted the command. This doesn't mean the node has acted on it yet: the node sends a new reading right after any change, so the dashboard confirms the command by polling [GET /api/devices](#get-apidevices) until the node's `latest.mode` / `latest.fan` shows it.

```json
{
  "deviceId": "PLANT-01",
  "command": { "cmd": "fan", "on": true },
  "topic": "irrigation/PLANT-01/command",
  "sentAt": 1797231251501
}
```

| Field | Meaning |
|---|---|
| `deviceId` | The node the command was sent to |
| `command` | The exact JSON published |
| `topic` | The MQTT topic it was published to |
| `sentAt` | When the API published it, ms since 1970. Readings with a later `ts` were sent after the command |

**Responses**

| Code | Body |
|---|---|
| 202 | See above |
| 400 | `{"error": "Station IDs look like PLANT-01"}` |
| 400 | `{"error": "cmd must be \"mode\" or \"fan\""}` (also for a missing body; a non-object body gets `Send a JSON command, …`) |
| 400 | `{"error": "mode must be \"auto\" or \"manual\""}` |
| 400 | `{"error": "on must be true or false"}` |
| 400 | `{"error": "A mode command has only cmd and mode"}` or `{"error": "A fan command has only cmd and on"}` |
| 400 | `{"error": "There is no pump: the command is {\"cmd\":\"fan\",\"on\":true\|false}"}` for the old `"cmd":"pump"` |
| 400 | `{"error": "Change settings with PUT /api/devices/:id/settings"}` for `"cmd":"settings"` |
| 401 | See [Conventions](#conventions) |
| 404 | `{"error": "Station not found"}`: no such node, or it belongs to someone else |
| 500 | `{"error": "Server error"}`: MongoDB couldn't be reached |
| 502 | `{"error": "Could not reach the station's gateway (AWS IoT publish failed)"}`: the command was not sent. The server log says why (for example `IOT_ENDPOINT` not set or no publish permission) |

A 202 can still mean the node never gets the command (gateway or node offline: AWS IoT has no one to deliver it to). That is why the dashboard waits for the node's own reading instead of assuming the change happened.

```bash
# Room 1: fan on
curl -i -X POST http://localhost:3000/api/devices/PLANT-01/command \
  -H "X-Auth: $TOKEN" -H "Content-Type: application/json" \
  -d '{"cmd":"fan","on":true}'

# Room 2: fan on (same command, other node ID; Room 1 does not change)
curl -i -X POST http://localhost:3000/api/devices/PLANT-02/command \
  -H "X-Auth: $TOKEN" -H "Content-Type: application/json" \
  -d '{"cmd":"fan","on":true}'
```

## PUT /api/devices/:id

Renames a room. Only the node's owner can do it, and only the name changes: the device ID is fixed because it is the node's BLE name and part of its MQTT topics. Nothing is sent to the node.

Request body: `{"name": "Room 1"}` (a string of 1 to 40 characters after trimming; no other fields).

| Status | Body |
|---|---|
| 200 | `{"deviceId": "PLANT-01", "name": "Room 1", "tempMax": 26, "humMax": 60}` |
| 400 | `{"error": "Send only a name, for example {\"name\":\"Room 1\"}"}` or `{"error": "name must be 1 to 40 characters"}` or `{"error": "Station IDs look like PLANT-01"}` |
| 401 | Missing or invalid `X-Auth` token |
| 404 | `{"error": "Station not found"}` (no such node, or it belongs to someone else) |

```bash
curl -i -X PUT http://localhost:3000/api/devices/PLANT-01 \
  -H "X-Auth: $TOKEN" -H "Content-Type: application/json" \
  -d '{"name":"Room 1"}'
```

## PUT /api/devices/:id/settings

Changes a room node's automatic thresholds. In auto mode the node switches its fan on when the temperature reaches `tempMax` **or** the humidity reaches `humMax`, and off again once both readings are back below (with a small hysteresis on the node: 1 °C and 5 %). Only the node's owner can change them. The API saves them in MongoDB first, then publishes `{"cmd":"settings", …}` with **only the fields given** to `irrigation/<id>/command` (same route to the node as a command).

**Sending one threshold.** Either field can be sent alone: the node then gets `{"cmd":"settings","tempMax":…}` and nothing else, because the API never adds a field the client didn't send.

**Optional: a node with no humidity sensor** is sent `tempMax` alone by the dashboard, which hides the humidity threshold for such a node. The API doesn't know which sensors a node has, so it does not reject a `humMax` sent for such a node by another client: it would be saved and published, and the node skips it.

**Headers:** `X-Auth: <token>`

**Path parameter:** `id`, the node ID.

**Body:** at least one of these, nothing else. Values must be JSON numbers (decimals allowed), not strings.

| Field | Type | Range | Meaning |
|---|---|---|---|
| `tempMax` | number | 0 to 50 | Fan turns on at or above this temperature, °C |
| `humMax` | number | 0 to 100 | Fan turns on at or above this relative humidity, % |

**Response 200, sent to the node:**

```json
{
  "device": { "deviceId": "PLANT-01", "name": "Room 1", "tempMax": 27.5, "humMax": 65 },
  "published": true
}
```

Published to `irrigation/PLANT-01/command`: `{"cmd":"settings","tempMax":27.5,"humMax":65}`.

**Response 200 for `{"tempMax":24}` alone, to Room 2:** the saved `humMax` is still in `device`, but it was not published, so the node keeps the humidity threshold it has.

```json
{
  "device": { "deviceId": "PLANT-02", "name": "Room 2", "tempMax": 24, "humMax": 60 },
  "published": true
}
```

Published to `irrigation/PLANT-02/command`: `{"cmd":"settings","tempMax":24}`.

**Response 200, saved but not sent:** the thresholds are stored (and show in `GET /api/devices`), but AWS IoT refused the publish, so the node is still using its old values. Saving them again once the node is online sends them.

```json
{
  "device": { "deviceId": "PLANT-01", "name": "Room 1", "tempMax": 25, "humMax": 60 },
  "published": false,
  "warning": "Settings saved, but the room node couldn't be reached. Save them again when it's online."
}
```

Both are 200 because the request itself worked (the thresholds were saved); `published` says whether the node was sent them. As with commands, the dashboard confirms by polling `GET /api/devices` until the values it sent come back in the node's readings (`latest.tempMax`, and `latest.humMax` if it was sent).

**Responses**

| Code | Body |
|---|---|
| 200 | See above (`published` true or false) |
| 400 | `{"error": "Station IDs look like PLANT-01"}` |
| 400 | `{"error": "Send at least one of tempMax, humMax"}` (also for an empty body; a non-object body gets `Send a JSON object with tempMax and/or humMax`) |
| 400 | `{"error": "Unknown setting: soilMin. Allowed: tempMax, humMax"}` |
| 400 | `{"error": "tempMax must be a number from 0 to 50 (°C)"}` |
| 400 | `{"error": "humMax must be a number from 0 to 100 (%)"}` |
| 401 | See [Conventions](#conventions) |
| 404 | `{"error": "Station not found"}`: no such node, or it belongs to someone else |
| 500 | `{"error": "Server error"}`: MongoDB couldn't be reached; nothing was saved or sent |

```bash
# Room 1: both thresholds
curl -X PUT http://localhost:3000/api/devices/PLANT-01/settings \
  -H "X-Auth: $TOKEN" -H "Content-Type: application/json" \
  -d '{"tempMax":27.5,"humMax":65}'

# Room 2: tempMax alone (humMax stays as it is)
curl -X PUT http://localhost:3000/api/devices/PLANT-02/settings \
  -H "X-Auth: $TOKEN" -H "Content-Type: application/json" \
  -d '{"tempMax":24}'
```

## POST /api/assistant

The AI device assistant (extra credit). Answers a question about the logged-in user's rooms using their real data. Implemented in `cloud/routes/assistant.js`.

**How it works:** the API first loads the user's room nodes from MongoDB (ID, room name, `tempMax`, `humMax`) and each node's **last 20 readings** from DynamoDB (newest first, with ISO times). It rewrites them into a context that describes each room by what its node reports: `output` (from the reading's `out`; `"fan"` for both built rooms, and missing = fan), each reading's `state` (`running`/`stopped`, from `fan` 1/0) and `sensors` (`temperature` and `humidity`). Optional: a vent node is described with `output` `"vent"` and `open`/`closed`, and for a node that reports no humidity, no `hum` and no `humMax` (reported or saved) is sent at all and the system prompt tells Claude to say that room's data doesn't include humidity. It sends that JSON together with the question to **Claude (`claude-opus-5-5`, Anthropic)** through the `@anthropic-ai/sdk` package, with a fixed system prompt that tells it to answer only from that data, name the room by name and ID, and say plainly when the data doesn't support an answer. Only the user's own nodes are sent. If a node's readings can't be loaded, it is sent with a `readingsError` so the answer can say its data is unavailable.

**Read-only:** the route only reads MongoDB and DynamoDB, and Claude gets no tools, so it can't send commands or change settings. Changes go through [POST /api/devices/:id/command](#post-apidevicesidcommand) and [PUT /api/devices/:id/settings](#put-apidevicesidsettings).

**Headers:** `X-Auth: <token>`

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `question` | string | yes | 1 to 500 characters after trimming spaces |

**Response 200**

```json
{
  "answer": "Room 2 (PLANT-02) is warmer: 27 °C at 14:02:05, against 24 °C in Room 1 (PLANT-01). Room 2's fan is running because it is in auto mode and 27 °C is above its tempMax of 26 °C.",
  "devices": ["PLANT-01", "PLANT-02"],
  "model": "claude-opus-5-5"
}
```

| Field | Meaning |
|---|---|
| `answer` | Claude's plain-text answer. If Claude declines a question, this is a polite "can't answer that" message instead of an error |
| `devices` | The node IDs whose data was sent with the question (empty if the user has none) |
| `model` | The model that actually answered, as reported by the Claude API |

**Responses**

| Code | Body |
|---|---|
| 200 | See above |
| 400 | `{"error": "Ask a question of 1 to 500 characters"}`: missing, empty, non-string or too-long `question` |
| 401 | See [Conventions](#conventions) |
| 503 | `{"error": "The assistant is not configured"}`: `ANTHROPIC_API_KEY` isn't set on the server |
| 503 | `{"error": "The assistant is not configured correctly"}`: the Claude API rejected the key |
| 502 | Any other Claude API failure, with a message the page can show: `The assistant is busy right now. Try again in a minute.` (rate limit), `The AI service is overloaded right now. Try again shortly.`, `The assistant took too long to answer. Try again.` (25 s timeout), `Couldn't reach the AI service. Try again.`, `The AI service rejected the request`, `The AI service had an error. Try again.` |
| 500 | `{"error": "Server error"}`: MongoDB couldn't be reached |

The server log records only the error class and status, never the key or the prompt.

```bash
curl -X POST http://localhost:3000/api/assistant \
  -H "X-Auth: $TOKEN" -H "Content-Type: application/json" \
  -d '{"question":"Which room is warmer, and is the fan in Room 2 on?"}'
```

---

## Reading

One item in the DynamoDB table `Readings` (partition key `deviceId`, sort key `ts`). The node sends the JSON over BLE every 5 s and right after any change, the gateway publishes it unchanged to `irrigation/<id>/telemetry`, and the IoT rule adds `deviceId` and `ts` before saving it:

```sql
SELECT *, topic(2) AS deviceId, timestamp() AS ts FROM 'irrigation/+/telemetry'
```

| Field | Type | Set by | Meaning |
|---|---|---|---|
| `deviceId` | string | IoT rule | Node ID, taken from the MQTT topic |
| `ts` | number | IoT rule | When AWS received it, in milliseconds since 1970 |
| `id` | string | node | Node ID, from `DEVICE_ID` |
| `temp` | number | node | Room temperature, °C |
| `hum` | number | node | Room relative humidity, %. Optional: a node with no humidity sensor sends no `hum` field |
| `mode` | string | node | `auto` or `manual` |
| `fan` | number | node | 1 while the output is on (the fan; for an optional vent node, vent open), else 0 |
| `out` | string | node | What the output is: `"fan"` in both rooms (`"vent"` from an optional vent node). Missing in readings stored before this field existed; treat missing as `"fan"` |
| `tempMax` | number | node | The temperature threshold the node is using, °C |
| `humMax` | number | node | The humidity threshold the node is using, %. Optional: absent from a node with no humidity sensor |

Room 1: `{"id":"PLANT-01","temp":24,"hum":43,"mode":"auto","fan":0,"out":"fan","tempMax":26,"humMax":60}`

Room 2: `{"id":"PLANT-02","temp":27,"hum":48,"mode":"auto","fan":1,"out":"fan","tempMax":26,"humMax":60}`

(Examples of the format, not recorded readings.)

**How the website uses these:** `out` picks the wording (Fan on/off for both built rooms; Vent open/closed for an optional vent node) and a missing `hum` hides the humidity value, the humidity threshold and the humidity half of the auto rule. Nothing is decided from the node ID.

The rule stores every field, so older items from the irrigation milestone (`soil`, `pump`, `led`, `soilMin`, …) may still be in the table.

The dashboard marks a room "Offline?" when its newest reading is more than 30 seconds old.

## Planned for the final version

These aren't built yet.

| Method | Path | What it will do |
|---|---|---|
| DELETE | `/api/devices/:id` | Remove a room node from the account |

## Trying it

`cloud/requests.http` has every request above, in order, for the VS Code REST Client extension. Run them from the top: the login request saves the token, and the requests after it use that token.
