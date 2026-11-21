# Context for Peter's Claude session: board tasks before the handoff (Fri Nov 20, evening)

**How to use this file:** pull the repo (`git pull` on `main`) and attach this file, or point the session at it. It builds on two earlier files and doesn't replace them:

- `docs/peter-hardware-context.md`: the project, the team rules (section 15) and troubleshooting
- `docs/peter-station-status.md`: Peter's own status from this afternoon. It arrives with Peter's pull request (task 5), so until then it's only on Peter's machine

It contains no secrets.

**The situation:** Rafael is picking up the boards from Peter later tonight. The gateway has to be uploaded from Rafael's Mac, where `gateway/secrets.h` lives, and the milestone video is recorded there. Until the pickup, Peter gets everything as close to "plug in and it works" as he can. The tasks are in priority order.

**Milestone deadline:** tonight, 11:59 PM. **Cutoff for the sensor: 9 PM** (task 1).

---

## What's been decided since this afternoon

| Topic | Decision |
|---|---|
| Temperature sensor | **The TA confirmed it counts for the milestone.** Keep the DHT; no soil sensor needed tonight |
| Station board | nice!nano v2, built as **Adafruit Feather nRF52840 Express** (Adafruit nRF52 1.7.0). The Seeed XIAO build doesn't run on it |
| Telemetry JSON | Peter's temperature fields are in: `{"id":"PLANT-01","temp":23.4,"hum":41.0,"mode":"auto","pump":0,"led":0,"tempMax":28.0}`. The website is being updated to show temperature and humidity |
| Firmware | Peter's DHT version of `station/station.ino` and `station/config.h` is the milestone firmware. It goes in through a pull request (task 5), and Rafael merges it before he builds the submission zip |
| Website | Rafael's side. Pushes to `main` that change `cloud/` now go live automatically, so **Peter's branch must not touch `cloud/`** |

## Pin reference (nice!nano v2, Feather build)

With the Feather board selected, Arduino pin numbers are Feather numbers, not the nice!nano labels.

| nice!nano label | nRF52840 pin | Arduino (Feather) pin | Used for |
|---|---|---|---|
| 008 | P0.08 | **12** | DHT data (`DHT_PIN`) |
| 006 | P0.06 | **11** | LED through 330 Ω to GND (`LED_PIN`) |
| (no pin; internal) | P0.13 | **25** | Switches the nice!nano's **VCC** pin on and off (`VCC_EN_PIN`) |
| VCC | — | — | 3.3 V for the DHT, **only while P0.13 has it switched on** |
| GND | — | — | DHT GND, LED resistor |

---

## Task 1: get the DHT reading (do this first; cutoff 9 PM)

**Symptom now:** the Serial Monitor prints `DHT read failed` every 5 s.

A wrong DHT11/DHT22 setting usually gives **wrong numbers**, not failed reads. Reads that fail every time almost always mean the sensor has no power, or its data line isn't reaching pin 008. So check power first.

### 1a. Is the DHT getting power?
With the station running, measure DC volts from **VCC to GND** on the nice!nano. Use a multimeter: black probe on GND, red on VCC.

| Reading | Meaning | Fix |
|---|---|---|
| About 3.3 V | Power is fine | Go to 1b |
| 0 V | The firmware's guess about P0.13 is backwards: `HIGH` turns VCC **off** on this board | In `station/station.ino`, `setup()`: change `digitalWrite(VCC_EN_PIN, HIGH);` to `digitalWrite(VCC_EN_PIN, LOW);`, upload again, and measure again. Note it in the PR and fix the comment in `config.h` (`HIGH = on`) to match |

No multimeter? Put an LED with a 330 Ω resistor between VCC and GND (long leg toward VCC). Lit means VCC is on.

### 1b. Is the wiring right?
- **Sensor pins.** A bare 4-pin DHT, grille facing you, pins down, left to right: **1 VCC, 2 DATA, 3 not connected, 4 GND**. A 3-pin module has its own labels (S/DATA/OUT, +/VCC, −/GND), so read the labels and don't assume the order.
- **Pull-up.** A bare 4-pin sensor needs a **10 kΩ resistor from DATA to VCC**. Most 3-pin modules have one built in.
- **Data on 008**, the pin labeled 008 on the nice!nano, which is Arduino pin 12.
- **Header contact.** nice!nanos often come without soldered headers. Pins just pushed through a breadboard, or wires only touching the holes, give unreliable contact. If the headers aren't soldered, that's the most likely problem.
- **Never power the DHT from RAW or 5 V.** Its data line would then go to 5 V, which can damage the nRF52840.

### 1c. Test the sensor without Bluetooth
If power and wiring look right but reads still fail, rule out the firmware with the library's example sketch:

1. **File → Examples → DHT sensor library → DHTtester.** Board: **Adafruit Feather nRF52840 Express**.
2. Set `#define DHTPIN 12` and the `DHTTYPE` line that matches the sensor.
3. At the very start of `setup()`, add these three lines, which turn on VCC (use `LOW` if 1a showed that's what works):
   ```cpp
   pinMode(25, OUTPUT);
   digitalWrite(25, HIGH);
   delay(1000);
   ```
4. Upload and open the Serial Monitor at **9600 baud**. This example uses 9600, not 115200.

| Result | Meaning |
|---|---|
| Real numbers (for example `Humidity: 40.00%  Temperature: 23.00°C`) | The sensor and wiring work, so the problem is in the station sketch. Re-upload `station.ino` with the same pin, type and VCC setting |
| `nan`, both values `0.00`, or "Failed to read" | Still power or wiring. Back to 1a and 1b, or try the other DHT if there is one |

The nRF52 core builds with `-ffast-math`, so `isnan()` can't be trusted. That's why a failed read may print `nan` or zeros instead of the example's "Failed to read" message.

### 1d. Sensor type
Blue case = **DHT11**; white case = **DHT22** (also sold as AM2302). Set `DHT_TYPE` in `station/config.h` to match. With the wrong type, readings look odd: way too high, or stuck at small values.

**Done when:** with `station.ino` uploaded, the Serial Monitor (115200 baud) prints `{"id":"PLANT-01","temp":…,"hum":…,…}` every 5 s, with indoor-looking values (about 18–30 °C and 20–70 % humidity) and no `DHT read failed` lines.

**If it still fails at 9 PM:** stop and message Rafael with what was tried and what was measured. The team picks a fallback from `docs/milestone-video.md`. **Don't add made-up sensor values to the station firmware.** If the team ever chooses a simulated reading for the video, that has to be agreed and said on camera.

## Task 2: check the LED and the temperature rule

The station only switches the LED after a good reading, so do task 1 first. To test the LED by itself, upload **File → Examples → 01.Basics → Blink** with `LED_BUILTIN` replaced by `11`. If it never lights, the LED is probably backwards: the long leg goes to 006, and the short leg goes through 330 Ω to GND.

With `station.ino` running:
1. Note the room temperature it reports.
2. Hold the sensor between your fingers, or breathe on it gently, until `temp` goes above `TEMP_MAX` (28.0 °C). The LED turns **on** and the JSON shows `"led":1`. A DHT11 reports whole degrees and reacts slowly, so give it 20–60 s.
3. Let go. Once it's back under 28 °C, the LED turns off and the JSON shows `"led":0`.

If the sensor can't get above 28 °C, set `TEMP_MAX` in `config.h` to about room temperature plus 3 °C. **Tell Rafael the value,** because the video narration names it.

**Done when:** the LED goes on when the sensor is warm and off when it cools, matching `led` in the JSON. Take a short phone video of this; it's a backup clip for the milestone video.

## Task 3: check Bluetooth with nRF Connect (phone)
1. In the **Scanner** tab, find **PLANT-01** and tap **Connect**. The name is in the scan response, so it may take a second to appear. The station advertises even while the sensor fails.
2. Open the service `b04ee475-…`. On the telemetry characteristic `0c360fcc-…`, tap the **notify** icon (the down arrows).
3. Switch the value view to **UTF-8**. The JSON arrives every 5 s, but only once task 1 works; the station sends nothing until it has a good reading.
4. Optional: on the command characteristic `3116ec59-…`, write the text `{"cmd":"mode","mode":"auto"}`. The Serial Monitor prints `command received: …`.
5. **Disconnect** afterward. The station accepts only one connection, and the gateway needs it.

Screen-record step 3; it's the backup clip if the gateway's Bluetooth fails tonight.

**Done when:** JSON readings show up in nRF Connect every 5 s.

## Task 4: get the gateway board ready for Rafael

Peter **can't** upload the real gateway firmware. It needs `gateway/secrets.h`, which only exists on Rafael's Mac, and Peter's session must never ask for it, create a real one, or commit one (hardware context, section 15). But Peter can make sure the board, the cable and the Bluetooth link all work, so Rafael's upload is the only step left.

### 4a. Find a cable that carries data, and the right port
- Peter's PC didn't see the board this afternoon, most likely because of a **charge-only USB-C cable**. Try other cables until a new port appears: Windows **Device Manager → Ports (COM & LPT)**, or the Arduino IDE's port menu.
- The ESP32-S3-DevKitC-1 has **two USB-C ports**, labeled **UART** (or COM) and **USB**. Try both.
  - The **UART** port uses a USB-to-serial chip (CP2102N or CH343). If no port appears, Windows may need the driver for that chip.
  - The **USB** port needs no driver. For the Serial Monitor to work through it, set **Tools → USB CDC On Boot → Enabled**.
- **Write down** which cable and which port worked, and the exact text on the module's metal shield (for example `ESP32-S3-WROOM-1 N16R8`). The team still hasn't confirmed the gateway's exact model.

### 4b. Optional, but the most useful thing Peter can do: test the station → gateway Bluetooth link
This is section 12 of the hardware context. It checks the gateway's Bluetooth side with **placeholder** secrets, so no real ones are involved.

1. Set up Arduino IDE for the gateway (hardware context, section 9):
   - **esp32 by Espressif 3.3.13**, not 4.x
   - NimBLE-Arduino 2.5.2, PubSubClient 2.8, ArduinoJson 7.x
   - Board **ESP32S3 Dev Module**, **Partition Scheme → Huge APP (3MB No OTA/1MB SPIFFS)**
2. Copy `gateway/secrets.example.h` to `gateway/secrets.h`, **leaving the placeholders as they are**. Leave `FAKE_READINGS` at `0` in `gateway/config.h`.
3. Upload `gateway/gateway.ino`, keeping the working station nearby and nRF Connect disconnected.
4. Serial Monitor at 115200:
   - Wi-Fi and MQTT stay `down`. That's expected.
   - You should see `found PLANT-01, connecting`, `connected to PLANT-01 (MTU 247)`, and a status line with `stations=1 PLANT-01`.
5. **Delete the placeholder `gateway/secrets.h` afterward.** It's git-ignored, so it can't be committed by accident, but it must not be confused with the real one. Rafael's upload replaces this firmware anyway.

**Done when:** a port shows up reliably with a known cable, and (if 4b was done) the gateway's Serial Monitor shows `stations=1 PLANT-01`.

## Task 5: push the firmware as a pull request (not to `main`)

Rafael has to merge this **before** he builds the submission zip, which comes from `main`. Otherwise the zip contains the old soil firmware while the video shows the temperature station.

If the repo invite isn't accepted yet: <https://github.com/RafaelGarcia8/smart-irrigation/invitations>.

```bash
git checkout main
git pull
git checkout -b peter/temperature-station
# copy in Peter's working station/station.ino and station/config.h,
# and his docs/peter-station-status.md (update its section 1 table to match what works now)
git add station/station.ino station/config.h docs/peter-station-status.md
git commit -m "Station: DHT temperature version for the nice!nano (milestone)"
git push -u origin peter/temperature-station
gh pr create --base main --title "Station: DHT temperature version (milestone)" --body "Built as Adafruit Feather nRF52840 Express for the nice!nano v2. See docs/peter-station-status.md."
```

No `gh`? Open the repo on GitHub, and it offers **Compare & pull request** for the new branch.

- **Only these three files.** Nothing in `cloud/` (that would go live automatically once merged), `gateway/secrets.h` or `.env`.
- Put the settings that turned out right in the PR description: `DHT_TYPE`, the VCC polarity (HIGH or LOW), and `TEMP_MAX`.
- Keep the agreed interface: same name `PLANT-01`, same UUIDs, and the JSON fields exactly as in the table at the top.

## Task 6: hand off to Rafael

**Bring or pack:**
- [ ] The station, wired on its breadboard (leave it wired), plus its USB cable
- [ ] The ESP32-S3 gateway and **the data cable that worked**, labeled or taped to the board
- [ ] A 5 V USB power bank if there is one, so the station can run away from the laptop on camera
- [ ] Spare jumpers, the 330 Ω and 10 kΩ resistors, and spare LEDs

**Send Rafael a short message with:**
- [ ] Whether task 1 works, and the `DHT_TYPE` and VCC setting (HIGH or LOW) that made it work
- [ ] The `TEMP_MAX` value
- [ ] Which ESP32-S3 USB port (UART or USB) and which cable worked, and the text on the module's shield
- [ ] Whether the 4b Bluetooth test reached `stations=1 PLANT-01`
- [ ] The PR link
- [ ] Any backup clips (the LED video and the nRF Connect recording)

## Task 7: log the problems

Add a row for every new problem and its fix to section 8 of `docs/peter-station-status.md`, in the PR. They become the report's challenges and lessons:

```
| Nov 20 | Peter | what happened | the fix |
```

---

## Rules (short version of hardware context, section 15)

- **Secrets:** never ask for, create, print or commit `secrets.h`, certificates, keys, `.env`, Wi-Fi passwords or database strings.
- **Git:** work on a branch with a PR. Never push to `main`, and don't touch `cloud/`.
- **Interfaces:** don't change the BLE name, the UUIDs or the JSON field names.
- **Electrical:** only 3.3 V to the DHT and the GPIO pins. Measure before plugging anything in when unsure.
- **AWS:** Peter has no AWS access and doesn't need it. Evan checks the AWS side.
