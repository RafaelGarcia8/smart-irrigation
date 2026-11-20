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
| AWS IoT Core and DynamoDB | Set up in Evan's account (us-east-2) by `aws/evan-aws.sh`: IoT Thing, policy and certificate; rule `irrigation_telemetry` → table `Readings`. A test reading published to IoT Core was stored in DynamoDB. The gateway's certificate and endpoint are in `gateway/secrets.h`. |
| Accounts and API (`cloud/`) | Working locally: register, log in (bcryptjs + jwt-simple, `X-Auth` header), add a station, list stations, read a station's readings. |
| Web app (`cloud/public/`) | Working locally: home, register (with form validation), log in, and a dashboard with one card per station and an add-station form. Mobile-first layout. |
| Lambda + API Gateway | Deployed: <https://l2hp5u0wmg.execute-api.us-east-2.amazonaws.com>. Checked Nov 19: pages load, the demo login reaches MongoDB Atlas, and the dashboard shows PLANT-01's reading from DynamoDB. |
| Milestone video | _Link goes here_ |

Test account for the demo: username `demo`, password `plants-are-cool`.

## AWS setup (Evan runs it)

Everything runs in Evan's AWS account, region **us-east-2**. His account belongs to a university organization that allows only us-east-2 (us-east-1, us-west-1 and us-west-2 are blocked) and doesn't allow console passwords for IAM users, so Rafael has no access to it. Evan runs one script, and Rafael gets back one file with no secrets in it.

**1. Rafael:** `./aws/make-evan-bundle.sh`, then AirDrop `build/evan-aws.zip` to Evan. The zip holds the website code, the database secrets from `cloud/.env`, and a certificate request for the gateway. The gateway's private key stays in `gateway/certs/` on Rafael's laptop.

**2. Evan (about 5 minutes, in the AWS console):**

1. Open **CloudShell** (the `>_` icon in the top bar) → **Actions → Upload file →** `evan-aws.zip`
2. `unzip -o evan-aws.zip -d irrigation && bash irrigation/evan-aws.sh`
   It uses us-east-2 and first checks what the account allows; if a service is blocked it stops before creating anything. (`REGION=… bash irrigation/evan-aws.sh` picks another region.)
3. **Actions → Download file →** `for-rafael.json`, and send it to Rafael.

The script creates:
- the roles `irrigation-rule-role` and `irrigation-lambda-role`
- the `Readings` table
- the IoT policy, Thing and certificate
- the rule `irrigation_telemetry`, with errors logged to `/irrigation/iot-errors`
- the Lambda function `irrigation-app` and the HTTP API `irrigation-api`

Then it sends a test reading through IoT Core into DynamoDB and checks that the website answers. Running it again is safe.

**3. Rafael:** `./aws/apply-evan-output.sh ~/Downloads/for-rafael.json` saves the certificate (and checks it matches the private key), fills in the AWS part of `gateway/secrets.h`, adds `IOT_ENDPOINT` to `cloud/.env`, and prints the website address.

**Updating the website:** see "Updating the website on AWS" below. Once auto-deploy is set up, a push to `main` is enough.

**Only Evan can see the AWS console** (MQTT test client, DynamoDB items, CloudWatch logs). For debugging, or the video's AWS segments, he shares his screen.

## How to run each part

### Cloud: API and website (`cloud/`)

1. Node.js 20.6 or newer (for `--env-file`), and `npm install -g nodemon` for development.
2. `cd cloud && npm install`
3. Copy `.env.example` to `.env` and fill in the MongoDB Atlas connection string and a JWT secret (`openssl rand -hex 32`). `.env` is git-ignored.
4. `npm run dev` (or `npm start`), then open <http://localhost:3000>.
5. API tests: open `cloud/requests.http` in VS Code with the REST Client extension and click **Send Request** from the top down.
6. Readings come from DynamoDB in Evan's account, which this laptop can't reach, so locally the dashboard says readings are unavailable. Check readings on the deployed website.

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
4. `aws/apply-evan-output.sh` creates `gateway/secrets.h` with the AWS endpoint and the three certificates filled in (see AWS setup above); add your hotspot name and password to it. `secrets.h` is git-ignored.
5. To test AWS before a station works, set `FAKE_READINGS` to `1` in `gateway/config.h`. The gateway then publishes a fake PLANT-01 reading every 5 s.
6. The Serial Monitor (115200) prints a status line every 10 s: Wi-Fi, MQTT, and which stations are connected.

### Updating the website on AWS

**Auto-deploy (GitHub Actions):** `.github/workflows/deploy.yml` uploads `cloud/` to the Lambda function on every push to `main` that changes `cloud/`, and on demand (**Actions → Deploy website → Run workflow**). It signs in to Evan's account through GitHub's OIDC sign-in, as a role that can only upload code to `irrigation-app`, so no AWS keys are stored in GitHub. It stays skipped until the repository variable `AWS_DEPLOY_ROLE_ARN` is set. One-time setup (5 minutes for Evan in CloudShell, then one variable for Rafael): `docs/evan-deploy-setup.md`.

**Secrets and other settings** (MongoDB, JWT secret, keys) live in the function's environment variables, which auto-deploy can't change. To change them: `./aws/make-evan-bundle.sh` from an up-to-date `main`, then Evan uploads the zip and runs `evan-aws.sh` again (AWS setup above). That's also how code got deployed before auto-deploy.

`cloud/deploy.sh` does the same from a laptop that has AWS credentials (`--dry-run` only builds `build/app.zip`; `--create` also creates the function and API).

## Interfaces and notes

- `docs/interfaces.md`: BLE UUIDs, JSON formats and MQTT topics shared by the station, gateway and AWS.
- `docs/api.md`: every API endpoint with its parameters, responses and status codes.
- `docs/milestone-video.md`: the milestone video's shot list and narration.
- `docs/evan-deploy-setup.md`: Evan's one-time setup for GitHub auto-deploy, and what it allows.
- `docs/peter-hardware-context.md`: context for Peter's Claude session: the hardware, wiring, substitutes and firmware.
- `docs/log.md`: problems we hit and how we fixed them (for the report).
