# Smart Irrigation (ECE 413 · Make It Smart)

Two plant stations measure soil moisture (and later, the water left in their jar) and water the plant when the soil is dry.
Each station sends its readings over Bluetooth Low Energy to an ESP32-S3 gateway, which publishes them to AWS IoT Core over MQTT with TLS.
An IoT rule stores every reading in DynamoDB, and a web app shows each station's latest reading after you log in.

```
nRF52840 station ──BLE──▶ ESP32-S3 gateway ──MQTT/TLS──▶ AWS IoT Core ──rule──▶ DynamoDB (Readings)
                                                                                     │
browser ◀── pages + JSON ── Express app (local, later Lambda + API Gateway) ◀────────┘
                                         └── MongoDB Atlas (accounts, stations)
```

## Team

| Member | Role |
|---|---|
| Rafael | Station and gateway firmware, AWS setup, API and website |
| Evan | AWS account |
| Peter | Hardware |

## Milestone (due Fri Nov 20): status

| Part | Status |
|---|---|
| Station firmware (`station/`) | Written and compiles. Reads soil moisture every 5 s, turns the LED on when the soil is dry, and sends each reading over BLE as `PLANT-01`. Needs the board to upload and calibrate. |
| Gateway firmware (`gateway/`) | Written and compiles. Connects to Wi-Fi and AWS IoT Core (MQTT/TLS), connects to up to two stations over BLE, publishes their readings, and routes commands to the right station. Needs the board and the AWS certificate. |
| AWS IoT Core and DynamoDB | Scripted and tested against a simulated AWS CLI: `aws/setup.sh` creates the IoT Thing, policy and certificate, the rule `irrigation_telemetry` → table `Readings`, and checks that a test reading gets stored. Waiting for Evan to run `aws/evan-setup.sh`. |
| Accounts and API (`cloud/`) | Working locally: register, log in (bcryptjs + jwt-simple, `X-Auth` header), add a station, list stations, read a station's readings. |
| Web app (`cloud/public/`) | Working locally: home, register (with form validation), log in, and a dashboard with one card per station and an add-station form. Mobile-first layout. |
| Lambda + API Gateway | `aws/setup.sh` creates both through `cloud/deploy.sh --create` and checks the site answers. Not run yet (optional for the milestone). |
| Milestone video | _Link goes here_ |

Test account for the demo: username `demo`, password `plants-are-cool`.

## AWS setup (one time)

Everything runs in Evan's AWS account, region us-east-1. Evan does one step; Rafael's script does the rest.

**Evan (about 2 minutes, from any computer):**

1. Sign in to the AWS console and open **CloudShell** (the `>_` icon in the top bar).
2. **Actions → Upload file →** `aws/evan-setup.sh`, then run `bash evan-setup.sh`.
3. Send Rafael what it prints at the end, privately (AirDrop or a DM).

Evan's account belongs to a university organization whose policy blocks console passwords for IAM users, so the script prints an **access key** for Rafael instead of a password. In an account without that block, it prints a sign-in link and a temporary password.

It creates only IAM things: Rafael's IAM user (PowerUserAccess, so no IAM or billing access) and his access key, the roles `irrigation-lambda-role` and `irrigation-rule-role`, and optionally a $10/month budget alert.

**Rafael (about 5 minutes):**

1. `aws configure` with the access key from Evan, region `us-east-1`, output `json`. Check it with `aws sts get-caller-identity`, which should end in `user/rafael`.
2. `./aws/setup.sh`

For the AWS console (MQTT test client, DynamoDB items, logs), run `./aws/console.sh`, or `./aws/console.sh mqtt`, `readings` or `logs` to open that page directly. It signs you in for 12 hours using your access key, since there's no console password.

`aws/setup.sh` creates the `Readings` table, the IoT policy, Thing and certificate, and the IoT rule. It saves the certificates in `gateway/certs/` (git-ignored), fills in the AWS part of `gateway/secrets.h`, and adds `IOT_ENDPOINT` to `cloud/.env`. Then it deploys the website to Lambda + API Gateway. Last, it sends a test reading through IoT Core into DynamoDB, checks that the website answers, and prints its address. Running it again is safe; use `--no-deploy` to skip the website.

## How to run each part

### Cloud: API and website (`cloud/`)

1. Node.js 20.6 or newer (for `--env-file`), and `npm install -g nodemon` for development.
2. `cd cloud && npm install`
3. Copy `.env.example` to `.env` and fill in the MongoDB Atlas connection string and a JWT secret (`openssl rand -hex 32`). `.env` is git-ignored.
4. `npm run dev` (or `npm start`), then open <http://localhost:3000>.
5. API tests: open `cloud/requests.http` in VS Code with the REST Client extension and click **Send Request** from the top down.
6. Readings come from DynamoDB, so the laptop needs AWS credentials: `aws configure` with your IAM user's access key, region `us-east-1`. Without them the dashboard says readings are unavailable.

### Plant station (`station/`)

1. Arduino IDE: board package **Seeed nRF52 Boards** (not the mbed one), board **Seeed XIAO nRF52840**.
2. Wiring: soil sensor VCC → 3V3, GND → GND, AOUT → A0. LED on D8 through a 330 Ω resistor to GND.
3. Upload `station/station.ino`, open the Serial Monitor at 115200 baud, and note the `raw=` value in open air and in water. Put them in `station/config.h` as `SOIL_DRY` and `SOIL_WET`, then upload again.
4. Check with the **nRF Connect** phone app: connect to `PLANT-01` and turn on notifications for the telemetry characteristic. A JSON reading arrives every 5 s.
5. For the second station, change `DEVICE_ID` to `PLANT-02` in `config.h` and recalibrate.

On macOS the Seeed package calls `python`, which doesn't exist. Fix it once with a `platform.local.txt` in the package folder that points the UF2 step at `/usr/bin/python3` (see `docs/log.md`).

### Gateway (`gateway/`)

1. Arduino IDE: board package **esp32 version 3.3.13**. Don't update to 4.x: NimBLE-Arduino doesn't compile with it. Board **ESP32S3 Dev Module**.
2. Tools menu: **Partition Scheme → Huge APP (3MB No OTA/1MB SPIFFS)**; the sketch is too close to the default 1.2 MB limit. If the Serial Monitor stays blank, set **USB CDC On Boot → Enabled**.
3. Libraries: NimBLE-Arduino, PubSubClient, ArduinoJson.
4. `aws/setup.sh` creates `gateway/secrets.h` with the AWS endpoint and the three certificates filled in; add your hotspot name and password to it. (Without the script, copy `gateway/secrets.example.h` and fill in all of it.) `secrets.h` is git-ignored.
5. To test AWS before a station works, set `FAKE_READINGS` to `1` in `gateway/config.h`. The gateway then publishes a fake PLANT-01 reading every 5 s.
6. The Serial Monitor (115200) prints a status line every 10 s: Wi-Fi, MQTT, and which stations are connected.

### Deploying to AWS Lambda

`aws/setup.sh` creates the Lambda function `irrigation-app` and the HTTP API `irrigation-api` the first time. After that:

```bash
./cloud/deploy.sh             # upload the code
./cloud/deploy.sh --env       # also copy the secrets from cloud/.env into Lambda
./cloud/deploy.sh --dry-run   # only build build/app.zip and list it
./cloud/deploy.sh --create    # create the function and API if they're missing (aws/setup.sh runs this)
```

Every run prints the website address.

## Interfaces and notes

- `docs/interfaces.md`: BLE UUIDs, JSON formats and MQTT topics shared by the station, gateway and AWS.
- `docs/api.md`: every API endpoint with its parameters, responses and status codes.
- `docs/milestone-video.md`: the milestone video's shot list and narration.
- `docs/log.md`: problems we hit and how we fixed them (for the report).
