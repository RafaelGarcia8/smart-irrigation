# API documentation

The Express app in `cloud/` serves the web pages and a JSON API under `/api`.
Accounts and stations are stored in MongoDB Atlas (Mongoose). Sensor readings are stored in DynamoDB by the AWS IoT rule; the API only reads them.
Commands and settings go to a station by publishing to its AWS IoT topic `irrigation/<id>/command` (`cloud/lib/iot.js`).

| Where it runs | Base URL |
|---|---|
| Laptop (`npm run dev`) | `http://localhost:3000/api` |
| AWS Lambda + API Gateway | `https://l2hp5u0wmg.execute-api.us-east-2.amazonaws.com/api` (printed by `aws/evan-aws.sh` and `aws/apply-evan-output.sh`) |

## Summary

| Method | Path | Token | What it does | Success |
|---|---|---|---|---|
| POST | `/api/users` | no | Create an account | 201 |
| POST | `/api/auth` | no | Log in and get a token | 200 |
| GET | `/api/devices` | yes | The user's stations, each with its newest reading | 200 |
| POST | `/api/devices` | yes | Register a station | 201 |
| GET | `/api/devices/:id/readings` | yes | A station's newest readings | 200 |
| POST | `/api/devices/:id/command` | yes | Switch auto/manual or run/stop the output | 202 |
| PUT | `/api/devices/:id/settings` | yes | Change `soilMin`, `doseSec`, `tempMax` and send them to the station | 200 |
| POST | `/api/assistant` | yes | Ask the AI device assistant about your stations (read-only) | 200 |

## Conventions

- Request bodies are JSON: send `Content-Type: application/json`. Form-encoded bodies also work.
- **Authentication:** `POST /api/auth` returns a token. Send it on every protected request in the `X-Auth` header. The token is a JWT made with `jwt-simple` that holds the username and is signed with `JWT_SECRET`. The web pages keep it in `localStorage` and remove it on log out.
- **Errors** come back as JSON with one `error` field, for example `{"error": "Station not found"}`.
- **Status codes used:**

| Code | Meaning here |
|---|---|
| 200 | OK, the body is the result |
| 201 | Created |
| 202 | Accepted: the command was handed to AWS IoT; the station hasn't confirmed it yet |
| 400 | Something is wrong with the request (missing or unknown field, value out of range, bad station ID, name taken) |
| 401 | No token, a bad token, or a wrong username or password |
| 404 | The station doesn't exist or belongs to another user |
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

## POST /api/users

Creates an account. The password is hashed with bcryptjs (10 salt rounds), and only the hash is stored.

**Body**

| Field | Type | Required |
|---|---|---|
| `username` | string | yes |
| `password` | string | yes |

The register page also checks that the username is 3 or more letters, digits or `_`, that the password is at least 8 characters, and that both password fields match. The API itself only requires both fields.

**Responses**

| Code | Body |
|---|---|
| 201 | `Created` (plain text) |
| 400 | `{"error": "Missing username and/or password"}` |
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
| 401 | `{"error": "Bad username"}` |
| 401 | `{"error": "Bad password"}` |

```bash
curl -X POST http://localhost:3000/api/auth \
  -H "Content-Type: application/json" \
  -d '{"username":"demo","password":"plants-are-cool"}'
```

## GET /api/devices

The logged-in user's stations sorted by station ID, each with its newest reading from DynamoDB.

**Headers:** `X-Auth: <token>`

**Response 200:** an array (empty if the user has no stations).

```json
[
  {
    "deviceId": "PLANT-01",
    "name": "Basil",
    "soilMin": 35,
    "doseSec": 5,
    "tempMax": 28,
    "latest": {
      "deviceId": "PLANT-01",
      "ts": 1795200000000,
      "id": "PLANT-01",
      "soil": 41,
      "mode": "auto",
      "pump": 0,
      "led": 1,
      "soilMin": 35
    }
  }
]
```

| Field | Meaning |
|---|---|
| `deviceId` | Station ID, `PLANT-` and two digits |
| `name` | The name the user gave it |
| `soilMin` | Soil moisture % below which the station waters (default 35) |
| `doseSec` | Seconds of pumping per watering (default 5) |
| `tempMax` | Temperature station: the output turns on above this °C (default 28) |
| `latest` | The newest reading (see [Reading](#reading)), or `null` if the station hasn't sent one yet |
| `readingsError` | Only present if DynamoDB couldn't be reached: `"Readings are unavailable right now"`. `latest` is then `null`, and the station list still loads |

**Responses:** 200, or 401 (see [Conventions](#conventions)).

```bash
curl http://localhost:3000/api/devices -H "X-Auth: $TOKEN"
```

## POST /api/devices

Registers a station to the logged-in user. Station IDs are unique across all users, so a station belongs to exactly one account.

**Headers:** `X-Auth: <token>`

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `deviceId` | string | yes | Must match `PLANT-` and two digits, for example `PLANT-01`. It must be the same as the station's `DEVICE_ID` in `station/config.h` |
| `name` | string | no | Defaults to the station ID |

**Responses**

| Code | Body |
|---|---|
| 201 | The new station: `{"_id": "…", "deviceId": "PLANT-01", "name": "Basil", "owner": "demo", "soilMin": 35, "doseSec": 5, "tempMax": 28, "__v": 0}` |
| 400 | `{"error": "Station IDs look like PLANT-01"}` |
| 400 | `{"error": "That station is already registered"}` |
| 401 | See [Conventions](#conventions) |

```bash
curl -X POST http://localhost:3000/api/devices \
  -H "X-Auth: $TOKEN" -H "Content-Type: application/json" \
  -d '{"deviceId":"PLANT-01","name":"Basil"}'
```

## GET /api/devices/:id/readings

A station's newest readings, newest first. Only the station's owner can read them.

**Headers:** `X-Auth: <token>`

**Query parameter:** `limit`, the number of readings (default 1, at most 100).

**Responses**

| Code | Body |
|---|---|
| 200 | An array of [readings](#reading), newest first (empty if there are none yet) |
| 401 | See [Conventions](#conventions) |
| 404 | `{"error": "Station not found"}`: no such station, or it belongs to someone else |
| 500 | `{"error": "Server error"}`: DynamoDB couldn't be reached |

```bash
curl "http://localhost:3000/api/devices/PLANT-01/readings?limit=10" -H "X-Auth: $TOKEN"
```

## POST /api/devices/:id/command

Sends one command to one station: switch between automatic and manual control, or run or stop its output (the pump; the LED on the temperature station). Only the station's owner can send it.

**How it reaches exactly one station:** the API publishes the command JSON to the AWS IoT topic `irrigation/<id>/command`. The ESP32-S3 gateway subscribes to `irrigation/+/command`, takes the station ID from the topic, and writes the JSON over BLE only to the connected station with that name. A command to `PLANT-02` never reaches `PLANT-01`.

**Headers:** `X-Auth: <token>`

**Path parameter:** `id`, the station ID (`PLANT-` and two digits).

**Body:** exactly one of these (the formats in `docs/interfaces.md`). Fields not listed are rejected, and the API rebuilds the command from the checked fields, so nothing else is forwarded.

| Body | What the station does |
|---|---|
| `{"cmd":"mode","mode":"auto"}` | Back to automatic (sensor) control |
| `{"cmd":"mode","mode":"manual"}` | Manual control: output stays off until a `pump` command |
| `{"cmd":"pump","on":true,"sec":5}` | Runs the output for `sec` seconds (whole number, 1 to 15) and switches to manual. If `sec` is left out, the station's saved `doseSec` is used |
| `{"cmd":"pump","on":false}` | Stops the output now |

Settings aren't sent here: use [PUT /api/devices/:id/settings](#put-apidevicesidsettings).

**Response 202:** AWS IoT accepted the command. This doesn't mean the station has acted on it yet: the station sends a new reading right after any change, so the dashboard confirms the command by polling [GET /api/devices](#get-apidevices) until the station's `latest.mode` / `latest.pump` (or `latest.led`) shows it.

```json
{
  "deviceId": "PLANT-01",
  "command": { "cmd": "pump", "on": true, "sec": 5 },
  "topic": "irrigation/PLANT-01/command",
  "sentAt": 1797228819997
}
```

| Field | Meaning |
|---|---|
| `deviceId` | The station the command was sent to |
| `command` | The exact JSON published (with `sec` filled in from `doseSec` if it was left out) |
| `topic` | The MQTT topic it was published to |
| `sentAt` | When the API published it, ms since 1970. Readings with a later `ts` were sent after the command |

**Responses**

| Code | Body |
|---|---|
| 202 | See above |
| 400 | `{"error": "Station IDs look like PLANT-01"}` |
| 400 | `{"error": "cmd must be \"mode\" or \"pump\""}` (also for a missing or non-JSON body: `Send a JSON command, …`) |
| 400 | `{"error": "mode must be \"auto\" or \"manual\""}` |
| 400 | `{"error": "on must be true or false"}` |
| 400 | `{"error": "sec must be a whole number of seconds from 1 to 15"}` |
| 400 | `{"error": "A mode command has only cmd and mode"}` (likewise `A pump-on command has only cmd, on and sec`, `A pump-off command has only cmd and on`) |
| 400 | `{"error": "Change settings with PUT /api/devices/:id/settings"}` for `"cmd":"settings"` |
| 401 | See [Conventions](#conventions) |
| 404 | `{"error": "Station not found"}`: no such station, or it belongs to someone else |
| 500 | `{"error": "Server error"}`: MongoDB couldn't be reached |
| 502 | `{"error": "Could not reach the station's gateway (AWS IoT publish failed)"}`: the command was not sent. The server log says why (for example `IOT_ENDPOINT` not set or no publish permission) |

A 202 can still mean the station never gets the command (gateway or station offline: AWS IoT has no one to deliver it to). That is why the dashboard waits for the station's own reading instead of assuming the change happened.

```bash
curl -i -X POST http://localhost:3000/api/devices/PLANT-01/command \
  -H "X-Auth: $TOKEN" -H "Content-Type: application/json" \
  -d '{"cmd":"mode","mode":"manual"}'
```

## PUT /api/devices/:id/settings

Changes a station's automatic-control settings. Only the station's owner can change them. The API saves them in MongoDB first, then publishes `{"cmd":"settings", …}` with only the fields given to `irrigation/<id>/command` (same route to the station as a command).

**Headers:** `X-Auth: <token>`

**Path parameter:** `id`, the station ID.

**Body:** at least one of these, nothing else. Numbers must be JSON numbers, not strings.

| Field | Type | Range | Meaning |
|---|---|---|---|
| `soilMin` | whole number | 0 to 100 | Soil station: waters when soil moisture % drops below this |
| `doseSec` | whole number | 1 to 15 | Soil station: seconds of pumping per watering |
| `tempMax` | number | 0 to 60 | Temperature station: the output turns on above this °C |

**Response 200, sent to the station:**

```json
{
  "device": { "deviceId": "PLANT-01", "name": "Basil", "soilMin": 40, "doseSec": 5, "tempMax": 30.5 },
  "published": true
}
```

Published to `irrigation/PLANT-01/command`: `{"cmd":"settings","soilMin":40,"tempMax":30.5}`.

**Response 200, saved but not sent:** the settings are stored (and show in `GET /api/devices`), but AWS IoT refused the publish, so the station is still using its old values. Saving them again once the station is online sends them.

```json
{
  "device": { "deviceId": "PLANT-01", "name": "Basil", "soilMin": 35, "doseSec": 7, "tempMax": 28 },
  "published": false,
  "warning": "Settings saved, but the station couldn't be reached. Save them again when it's online."
}
```

Both are 200 because the request itself worked (the settings were saved); `published` says whether the station was sent them. As with commands, the dashboard confirms by polling `GET /api/devices` until `latest.soilMin` / `latest.doseSec` / `latest.tempMax` match.

**Responses**

| Code | Body |
|---|---|
| 200 | See above (`published` true or false) |
| 400 | `{"error": "Station IDs look like PLANT-01"}` |
| 400 | `{"error": "Send at least one of soilMin, doseSec, tempMax"}` (also for an empty body; a non-object body gets `Send a JSON object with …`) |
| 400 | `{"error": "Unknown setting: name. Allowed: soilMin, doseSec, tempMax"}` |
| 400 | `{"error": "soilMin must be a whole number from 0 to 100"}` |
| 400 | `{"error": "doseSec must be a whole number of seconds from 1 to 15"}` |
| 400 | `{"error": "tempMax must be a number from 0 to 60 (°C)"}` |
| 401 | See [Conventions](#conventions) |
| 404 | `{"error": "Station not found"}`: no such station, or it belongs to someone else |
| 500 | `{"error": "Server error"}`: MongoDB couldn't be reached; nothing was saved or sent |

```bash
curl -X PUT http://localhost:3000/api/devices/PLANT-01/settings \
  -H "X-Auth: $TOKEN" -H "Content-Type: application/json" \
  -d '{"soilMin":40,"doseSec":6}'
```

## POST /api/assistant

The AI device assistant (extra credit). Answers a question about the logged-in user's stations using their real data. Implemented in `cloud/routes/assistant.js`.

**How it works:** the API first loads the user's stations from MongoDB (ID, name, `soilMin`, `doseSec`, `tempMax`) and each station's **last 20 readings** from DynamoDB (newest first, with ISO times). It sends that JSON together with the question to **Claude (`claude-opus-5-5`, Anthropic)** through the `@anthropic-ai/sdk` package, with a fixed system prompt that tells it to answer only from that data, name the station by ID and name, and say plainly when the data doesn't support an answer. Only the user's own stations are sent. If a station's readings can't be loaded, it is sent with a `readingsError` so the answer can say its data is unavailable.

**Read-only:** the route only reads MongoDB and DynamoDB, and Claude gets no tools, so it can't send commands or change settings. Changes go through [POST /api/devices/:id/command](#post-apidevicesidcommand) and [PUT /api/devices/:id/settings](#put-apidevicesidsettings).

**Headers:** `X-Auth: <token>`

**Body**

| Field | Type | Required | Notes |
|---|---|---|---|
| `question` | string | yes | 1 to 500 characters after trimming spaces |

**Response 200**

```json
{
  "answer": "PLANT-01 (Basil) last reported 41% soil moisture at 14:02:05, above its soilMin of 35, so it isn't watering. It's in auto mode with the pump off.",
  "devices": ["PLANT-01", "PLANT-02"],
  "model": "claude-opus-5-5"
}
```

| Field | Meaning |
|---|---|
| `answer` | Claude's plain-text answer. If Claude declines a question, this is a polite "can't answer that" message instead of an error |
| `devices` | The station IDs whose data was sent with the question (empty if the user has none) |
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
  -d '{"question":"Does PLANT-02 need water?"}'
```

---

## Reading

One item in the DynamoDB table `Readings` (partition key `deviceId`, sort key `ts`). The station sends the JSON over BLE, the gateway publishes it unchanged to `irrigation/<id>/telemetry`, and the IoT rule adds `deviceId` and `ts` before saving it:

```sql
SELECT *, topic(2) AS deviceId, timestamp() AS ts FROM 'irrigation/+/telemetry'
```

| Field | Type | Set by | Meaning |
|---|---|---|---|
| `deviceId` | string | IoT rule | Station ID, taken from the MQTT topic |
| `ts` | number | IoT rule | When AWS received it, in milliseconds since 1970 |
| `id` | string | station | Station ID, from `DEVICE_ID` |
| `temp` | number | station | Milestone temperature station: temperature, °C |
| `hum` | number | station | Milestone temperature station: relative humidity, % |
| `tempMax` | number | station | Milestone temperature station: the LED turns on above this temperature (°C, default 28.0) |
| `soil` | number | station | Soil moisture, 0 (dry) to 100 (wet) % (soil stations) |
| `mode` | string | station | `auto` or `manual` |
| `pump` | number | station | 1 while the pump runs, else 0 |
| `led` | number | station | Milestone output: 1 when it's hotter than `tempMax` (temperature station) or the soil is below `soilMin` (soil station) |
| `soilMin` | number | station | The threshold the station is using |
| `water` | number | station | Water left in the jar, % (final version) |
| `doseSec` | number | station | Pump seconds per watering (final version) |

The dashboard marks a station "Offline?" when its newest reading is more than 30 seconds old.

## Planned for the final version

These aren't built yet.

| Method | Path | What it will do |
|---|---|---|
| DELETE | `/api/devices/:id` | Remove a station from the account |

## Trying it

`cloud/requests.http` has every request above, in order, for the VS Code REST Client extension. Run them from the top: the login request saves the token, and the requests after it use that token.
