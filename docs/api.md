# API documentation

The Express app in `cloud/` serves the web pages and a JSON API under `/api`.
Accounts and stations are stored in MongoDB Atlas (Mongoose). Sensor readings are stored in DynamoDB by the AWS IoT rule; the API only reads them.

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

## Conventions

- Request bodies are JSON: send `Content-Type: application/json`. Form-encoded bodies also work.
- **Authentication:** `POST /api/auth` returns a token. Send it on every protected request in the `X-Auth` header. The token is a JWT made with `jwt-simple` that holds the username and is signed with `JWT_SECRET`. The web pages keep it in `localStorage` and remove it on log out.
- **Errors** come back as JSON with one `error` field, for example `{"error": "Station not found"}`.
- **Status codes used:**

| Code | Meaning here |
|---|---|
| 200 | OK, the body is the result |
| 201 | Created |
| 400 | Something is wrong with the request body (missing field, bad station ID, name taken) |
| 401 | No token, a bad token, or a wrong username or password |
| 404 | The station doesn't exist or belongs to another user |
| 500 | Server error (`{"error": "Server error"}`), for example the database can't be reached |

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
| `doseSec` | Seconds of pumping per watering (default 5; used in the final version) |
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
| 201 | The new station: `{"_id": "…", "deviceId": "PLANT-01", "name": "Basil", "owner": "demo", "soilMin": 35, "doseSec": 5, "__v": 0}` |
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

These aren't built yet. The formats they will send to the stations are in `docs/interfaces.md`.

| Method | Path | What it will do |
|---|---|---|
| PUT | `/api/devices/:id` | Change the name, `soilMin` and `doseSec`; sends a `settings` command to the station |
| POST | `/api/devices/:id/command` | Switch auto/manual mode or run the pump; published to `irrigation/<id>/command` |
| DELETE | `/api/devices/:id` | Remove a station from the account |
| POST | `/api/assistant` | AI device assistant (extra credit): answers questions about the user's stations |

## Trying it

`cloud/requests.http` has every request above, in order, for the VS Code REST Client extension. Run them from the top: the login request saves the token, and the requests after it use that token.
