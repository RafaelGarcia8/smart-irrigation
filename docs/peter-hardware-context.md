# Context for Peter's Claude session: Smart Irrigation hardware

**How to use this file:** save it as `CLAUDE.md` in the folder you open Claude in, or attach it at the start of a session. It describes the project, the hardware Peter is building, the firmware that runs on it, and the rules the team agreed on. Status is as of **Fri Nov 20, 2026**.

**First job in a new session:** section 5. Peter's parts may not match the ones the code was written for, so find out exactly what he has before wiring or uploading anything.

---

## 1. The project in one paragraph

ECE 413 "Make It Smart" project: a smart irrigation system. Two **plant stations** (Seeed XIAO nRF52840 boards) measure soil moisture and, in the final version, the water left in their jar, and water their plant with a small pump. Each station sends JSON readings over **Bluetooth Low Energy** to an **ESP32-S3 gateway**. The gateway publishes them to **AWS IoT Core** over MQTT with TLS. An IoT rule stores every reading in **DynamoDB**. A website (Express on AWS Lambda + API Gateway, accounts in MongoDB Atlas) shows each station's latest reading after you log in, and in the final version sends commands back down to a station.

```
XIAO nRF52840 station ──BLE──▶ ESP32-S3 gateway ──MQTT/TLS──▶ AWS IoT Core ──rule──▶ DynamoDB
   (PLANT-01, PLANT-02)          (phone hotspot Wi-Fi)                                   │
                                                                     website (Lambda) ◀──┘
commands (final version):  website → IoT Core → gateway → BLE write → that one station only
```

## 2. Team

| Person | Role |
|---|---|
| **Peter** | Hardware: owns the boards and parts, builds and wires the stations, calibrates the sensors, tests the hardware |
| Rafael | Station and gateway firmware, the website and API, the AWS setup scripts. Owns the GitHub repo |
| Evan | Owner of the AWS account. Only he can open the AWS console |

The code lives in the private GitHub repo `RafaelGarcia8/smart-irrigation`. Peter (GitHub `peterpug007`) was invited with write access on Nov 20. He accepts it from the GitHub email or at <https://github.com/RafaelGarcia8/smart-irrigation/invitations> (it expires after 7 days), then clones it:

```bash
git clone https://github.com/RafaelGarcia8/smart-irrigation.git
```

The two station files are also copied at the end of this file, in case he needs them before the invite is accepted.

## 3. Deadlines

| When | What |
|---|---|
| **Today, Fri Nov 20, 11:59 PM** | **Milestone** (+3 extra credit): one station reading its sensor and switching an LED, readings over BLE to the gateway, into AWS and DynamoDB, shown on the website. A video of 5 minutes or less |
| Sat Nov 21 → Sun Nov 29 | Phase 2: both stations fully built (water-level sensor, pump, two LEDs), commands in both directions. Thanksgiving is Thu Nov 26 |
| Mon Dec 14, 11:59 PM | Final project due |
| Through Dec 18 | The website must stay up |

## 4. Where things stand (Nov 20)

- **Cloud: done and live.** AWS IoT Core, the rule, DynamoDB, Lambda and the website all work in Evan's account (region us-east-2). A test reading went through IoT Core and DynamoDB and showed up on the website.
  - Website: <https://l2hp5u0wmg.execute-api.us-east-2.amazonaws.com>
  - Test login: username `demo`, password `plants-are-cool`
- **Station firmware** (`station/`): written and compiles. **It has never run on a real board.** It needs the board to upload and calibrate.
- **Gateway firmware** (`gateway/`): written, and it compiles with the real AWS certificates. It has never run on a real board.
- **Not yet known: which parts Peter actually has.** The code and pins were written for the planned kit in section 7: a **Seeed XIAO nRF52840**, an **ESP32-S3-DevKitC-1**, a capacitive soil sensor and so on. Peter may have different boards or parts. Section 5 finds out, and section 8 says what each substitute changes.

## 5. Start here: identify Peter's hardware

Do this before wiring or uploading anything, and send the result to Rafael. A wrong assumption about a board costs hours, and today is the milestone deadline.

**1. Collect what Peter has.** Ask him to lay everything out and photograph each part, front and back, close enough to read the printing. Claude can read photos. Order confirmations or product links help when the markings are unclear. For each part, look for:

| Part | How to tell what it is |
|---|---|
| nRF52840 board | **Seeed XIAO nRF52840**: thumb-sized, USB-C, "XIAO" printed on it. The **Sense** version has an extra chip (IMU and microphone) on the back. **Adafruit Feather nRF52840**: longer, "Feather nRF52840" on the board. **Arduino Nano 33 BLE**: "NANO 33 BLE" (or "BLE SENSE") on the back. **Nordic nRF52840 DK**: a large board with "nRF52840 DK" and "PCA10056" |
| ESP32 board | Read the metal shield on the module. "ESP32-S3-WROOM-1 N16R8" means an ESP32-S3 with 16 MB flash and 8 MB PSRAM. "ESP32-WROOM-32" is an original ESP32, **not** an S3. A thumb-sized board labeled "XIAO ESP32S3" is Seeed's. In the Arduino IDE, any upload prints the chip, for example `Chip is ESP32-S3 (QFN56)`, and the detected flash size |
| Soil sensor | Black board with a smooth blade, "Capacitive Soil Moisture Sensor v1.2/v2.0": **capacitive**. Two bare metal prongs, often with a small separate board with a blue potentiometer: **resistive** |
| Water-level sensor | Two "eyes" with "HC-SR04P" or "RCWL-1601" on the back: 3.3 V ultrasonic. Plain "HC-SR04": 5 V ultrasonic. A float on a stem: **float switch**. A red board with parallel traces: **analog water-level strip**. A small board with "VL53L0X" or "VL53L1X": **time-of-flight** |
| Pump driver | Read the part number on the transistor's body (IRLB8721, IRLZ44N, IRF520, TIP120, 2N2222…), or the module's name (relay module, "D4184" MOSFET module, L9110S, DRV8833, L298N) |
| Pump | The voltage on its label or listing (3–5 V, 6 V, 12 V) |
| Other | LEDs (single color or RGB), resistor values, breadboards, jumper wires, USB cables (connector type, and whether they carry data), power banks or adapters (output current) |

**2. Fill in this inventory** and send it to Rafael. Once Peter has repo access, add it as `docs/hardware.md` in a pull request.

| Role in the project | Planned part | What Peter has (exact model) | Qty | Status | What changes |
|---|---|---|---|---|---|
| Station board | XIAO nRF52840 | | 2 | | |
| Gateway board | ESP32-S3-DevKitC-1 | | 1 | | |
| Soil sensor | Capacitive v1.2 | | 2 | | |
| LEDs + resistors | 2 blue, 2 red, 330 Ω | | 4 | | |
| Water-level sensor | HC-SR04P | | 2 | | |
| Pump | 3–5 V submersible | | 2 | | |
| Pump driver | IRLB8721 + 220 Ω + 10 kΩ | | 2 | | |
| Flyback diode, capacitor | 1N5819, 470 µF | | 2 each | | |
| Station power | 5 V USB, ≥ 1 A | | 2 | | |
| Breadboards, wires, data cables | half-size, M-M/M-F, USB data | | 3 / kit / 3 | | |

**Status** is one of: *same*, *substitute, no code change*, *substitute, needs a code change*, or *missing*. Section 8 gives the "what changes" for common substitutes.

**3. Flag blockers right away.** The milestone (today) needs one nRF52840 board, the ESP32-S3, one analog soil sensor, one LED with a resistor (or the board's own LED, section 8), a breadboard, wires, and two USB data cables. If any of these is missing, or a board isn't an nRF52840 or ESP32-S3, tell Rafael immediately. The project spec calls for nRF52840 stations and an ESP32-S3 gateway, so a different chip family needs Rafael's (and maybe the TA's) OK.

**4. Only then wire and upload.** When a substitute needs only different pins or calibration, change `station/config.h`. When it needs code changes, say what and agree on it with Rafael before writing it.

## 6. Peter's tasks

### A. Milestone (today)

1. **Identify the hardware** (section 5) and send Rafael the inventory.
2. **Set up Arduino IDE 2** (section 9), with the board package that matches the station board.
3. **Wire the milestone station** on a breadboard (section 7, "Milestone"): the nRF52840 board, the soil sensor, one LED with a 330 Ω resistor. Adjust for any substitutes (section 8).
4. **Upload `station/station.ino`** with `config.h` next to it. Open the Serial Monitor at 115200 baud. Every 5 s it prints a line like:
   `raw=2870  {"id":"PLANT-01","soil":7,"mode":"auto","pump":0,"led":1,"soilMin":35}`
5. **Calibrate** (section 10): put the open-air and in-water `raw=` values into `SOIL_DRY` and `SOIL_WET` in `config.h`, then upload again.
6. **Check the LED rule:** dry sensor → `soil` below 35 → LED on. Sensor in water → LED off.
7. **Check BLE** with the **nRF Connect for Mobile** phone app (section 11). A JSON reading arrives every 5 s. **Disconnect nRF Connect afterwards**, because the station accepts only one connection and the gateway needs it.
8. **Gateway:** it has to be uploaded from **Rafael's laptop**, because `gateway/secrets.h` (Wi-Fi password, AWS certificate and private key) exists only there. Get the ESP32-S3, a USB data cable and the working station to Rafael, or meet. To test the gateway's BLE side on your own first, see section 12.
9. **Video:** the milestone video needs close-ups of the station: the sensor going from dry to wet and the LED reacting. Script: `docs/milestone-video.md` in the repo.
10. **Write down every problem and its fix** for the report (section 15).

### B. Phase 2 (Nov 21–29): full stations

1. Build **both** station breadboards completely (section 7, "Phase 2"): soil sensor, HC-SR04P water-level sensor, pump through an IRLB8721 MOSFET, blue and red LEDs. Use section 8 for any part that's different.
2. Test as you build: rails first, then LEDs, sensors and the pump switch (section 7 has the order).
3. Calibrate each station: soil dry/wet for each sensor, and empty/full distance for each jar.
4. The second station runs the same firmware with `DEVICE_ID "PLANT-02"` and its own calibration.
5. The Phase 2 firmware (pump, water level, commands) still has to be written. Section 13 has the agreed behavior. Agree with Rafael on who writes it. Whoever does keeps to the formats in section 14 and works on a branch with a pull request.
6. Reconnect tests with the gateway (section 13).

## 7. The planned hardware (what the code assumes)

### Parts

This is the kit the code and pins were written for. Section 8 covers substitutes.

| Part | Qty | Job | Needed for |
|---|---|---|---|
| Seeed XIAO nRF52840, headers soldered | 2 | Station brain + BLE | Milestone: 1. Phase 2: 2 |
| ESP32-S3-DevKitC-1 (N8R8 or N16R8) | 1 | Gateway | Milestone |
| Capacitive soil moisture sensor v1.2 | 2 + spare | Soil moisture | Milestone |
| Half-size breadboards + jumper wires (M-M, M-F) | 3 + kit | Wiring | Milestone |
| USB **data** cables | 3 | Uploading code, power | Milestone |
| LEDs: blue ×2, red ×2 | 4 | Milestone: dry soil. Phase 2: blue = pump running, red = water low | Milestone: 1 |
| Resistors: 330 Ω ×4, 220 Ω ×2, 10 kΩ ×2 | kit | LEDs, MOSFET gate, gate pull-down | Milestone: one 330 Ω |
| HC-SR04P ultrasonic sensor (3.3 V "P" version, or RCWL-1601) | 2 | Water left in the jar | Phase 2 |
| Mini submersible pump 3–5 V, with tubing | 2 | Waters the plant | Phase 2 |
| IRLB8721 N-MOSFET | 2 + spare | Switches the pump | Phase 2 |
| 1N5819 diode (1N4007 also fine) | 2 | Flyback protection across the pump | Phase 2 |
| 470 µF electrolytic capacitor, ≥ 10 V | 2 | Smooths the pump's start-up current | Phase 2 |
| 5 V USB power bank or wall adapter, ≥ 1 A | 2 | Runs each station away from a laptop | Phase 2 |
| Jar with lid + potted plant | 2 each | Reservoir and demo plant | Phase 2 |

Useful tools: a multimeter (check the rails before plugging parts in), a soldering iron (only if the headers aren't soldered, or to tin the pump's wire ends), tape or hot glue for mounting the HC-SR04P on the lid.

**Parts warnings:**
- The plain **HC-SR04** (no "P") needs 5 V and doesn't work from the XIAO. Use the HC-SR04P.
- Don't use an **IRF520 module** in place of the IRLB8721. It doesn't switch fully on at 3.3 V.
- **Charge-only USB cables** can't upload code. If no port shows up, try another cable first.

### Milestone wiring (one station)

| From | To |
|---|---|
| Soil sensor VCC | XIAO **3V3** |
| Soil sensor GND | XIAO **GND** |
| Soil sensor AOUT | XIAO **A0** |
| XIAO **D8** | LED long leg (anode). LED short leg → **330 Ω** → GND |

The gateway needs no breadboard; it runs from its USB cable.

### Phase 2 wiring (each station)

| XIAO pin | Connects to |
|---|---|
| A0 | Soil sensor AOUT |
| D1 | HC-SR04P TRIG |
| D2 | HC-SR04P ECHO |
| D3 | MOSFET gate, through 220 Ω. Also 10 kΩ from the gate to GND |
| D8 | Blue LED (pump running) through 330 Ω to GND |
| D9 | Red LED (water low) through 330 Ω to GND |
| 3V3 | 3.3 V rail: soil sensor VCC, HC-SR04P VCC |
| 5V | 5 V rail: pump + |
| GND | Both GND rails, joined |

**Pump driver:**
- The IRLB8721's legs, looking at the side with the writing, left to right: **Gate, Drain, Source**.
- Source → GND. Drain → pump − wire. Pump + wire → 5 V rail.
- 1N5819 diode across the pump wires, **stripe on the 5 V side**.
- 470 µF capacitor from 5 V to GND, **long leg on 5 V**, striped side on GND.

**Breadboard layout:** XIAO across the center gap. One power rail at 3.3 V (sensors), the other at 5 V (pump), GND rails joined. **Never connect the 5 V rail to the 3.3 V rail.** That can damage the board. The soil sensor (in the pot), the HC-SR04P (on the jar lid, facing down) and the pump (in the jar) connect by jumper wires. Keep the breadboard above and away from the water, and route the tubing so drips can't reach it.

**Build and test in this order:**
1. **Rails:** seat the XIAO, run 3V3, GND and 5V to the rails, plug in USB, and measure: about 3.3 V on one rail and about 5 V on the other.
2. **LEDs:** add both, upload a blink test on D8 and D9.
3. **Sensors:** add the soil sensor and the HC-SR04P.
4. **Pump switch:** MOSFET, resistors, diode, capacitor.
5. **Pump test:** with the pump **in water**, set D3 HIGH for 2 seconds. The pump runs only while D3 is HIGH, and the board doesn't reset when it starts.

Never run the pump dry. A backwards diode or capacitor shorts or pops, so check the stripes twice.

## 8. Substitutes: using the parts Peter has

For each role: what works as-is, what works with a change, and what to avoid. **Pins and calibration** go in `station/config.h`. **Code changes** go through Rafael (section 15). Effort estimates are rough.

### Station board

| Peter has | Works? | What changes |
|---|---|---|
| Seeed XIAO nRF52840, or XIAO nRF52840 Sense | Yes, as is | Pick the matching board in Tools → Board |
| Adafruit Feather nRF52840 (Express or Sense) | Yes. Same Bluefruit library, so the sketch code stays | Board package **Adafruit nRF52** (boards manager URL `https://adafruit.github.io/arduino-board-index/package_adafruit_index.json`). The pin names differ, so update `config.h`. Suggested: soil A0, LED 5, red LED 6, pump gate 9, TRIG 10, ECHO 11 (plain numbers, for example `const int LED_PIN = 5;`). The 5 V rail comes from the **USB** pin. If the build fails calling `python` on a Mac, it needs the same kind of fix as section 9, step 5, in the Adafruit package's folder |
| Arduino Nano 33 BLE / BLE Sense (incl. Rev2) | Yes, but **the BLE code has to be rewritten** (about 1–2 h) | Board package **Arduino Mbed OS Nano Boards** and the **ArduinoBLE** library; `bluefruit.h` doesn't exist there. Keep the same UUIDs, name and JSON. Check in nRF Connect that the name and the service UUID both show, and that a whole reading arrives in one notification (if it's cut off at 20 bytes, the MTU is the problem; tell Rafael). Its 5V pin is **not** connected unless a solder jumper is bridged, so the pump needs its own 5 V supply with GND shared |
| Nordic nRF52840 DK (PCA10056) | Possible, but slow | The usual route is the nRF Connect SDK (Zephyr, C), which means rewriting the station. The Adafruit nRF52 package lists the DK as a board, but it needs a different bootloader flashed first. Talk to Rafael before spending time on it; for the milestone, borrowing a XIAO or a Feather is faster |
| nRF52840 USB dongle, or a non-nRF52840 board (Arduino Uno, ESP32, Pico W…) | No | The spec calls for nRF52840 stations. Ask Rafael and the TA before using anything else |

### Gateway board

| Peter has | Works? | What changes |
|---|---|---|
| ESP32-S3-DevKitC-1 (any N…R… version) | Yes, as is | Board **ESP32S3 Dev Module**, Huge APP partition. It has two USB ports: "UART" (Serial works without settings) and "USB" (needs USB CDC On Boot → Enabled) |
| Seeed XIAO ESP32S3 (or Sense) | Yes | Board **XIAO_ESP32S3**, Huge APP partition if listed. **Attach the antenna** that comes with it, or Wi-Fi and BLE range are poor |
| Another ESP32-S3 board (Freenove, Waveshare, LOLIN S3…) | Usually yes | Board **ESP32S3 Dev Module**, with Tools → Flash Size set to the board's size |
| Original ESP32 (ESP32-WROOM-32), ESP32-C3 or ESP32-C6 | Probably works technically | The spec names the ESP32-S3; ask Rafael before using one. Board **ESP32 Dev Module** (or the matching C3/C6 board), Huge APP partition |
| ESP8266, Arduino with Wi-Fi only | No | No Bluetooth, so it can't be the gateway |

### Soil sensor

| Peter has | Works? | What changes |
|---|---|---|
| Capacitive v1.2 or v2.0 | Yes, as is | Calibrate. Some cheap units barely change between dry and wet; if so, try another one |
| Resistive two-prong probe (FC-28, YL-69, HL-69) with its small board | Yes | Use the board's **AO** pin, not DO. Calibration handles the direction. The prongs corrode when powered all the time; for the final, power VCC from a spare pin and switch it on only while reading (a small code change) |
| I²C soil sensor (Adafruit STEMMA, "seesaw") | Yes, with a code change | Adafruit_seesaw library; wire SDA/SCL (XIAO D4/D5); `readSoilPercent()` changes. Calibrate the same way |

**Always power analog sensors from 3V3, not 5 V.** On 5 V their output can go above 3.3 V and damage the nRF52840's analog pin.

### LEDs

| Peter has | What to do |
|---|---|
| Any single-color LED | Works with a 220 Ω–1 kΩ resistor |
| RGB LED | Use one color pin per output. Common-cathode: the common leg goes to GND. Common-anode: the common leg goes to 3V3, and the logic flips (HIGH = off), so the firmware's `digitalWrite` has to be inverted |
| No external LED (milestone emergency only) | The XIAO's own RGB LED works: `LED_PIN = LED_RED`. It's **active LOW**, so `digitalWrite(LED_PIN, ledState ? HIGH : LOW)` becomes `ledState ? LOW : HIGH`. An external LED reads better on video |

### Water-level sensor (Phase 2)

| Peter has | Works? | What changes |
|---|---|---|
| HC-SR04P or RCWL-1601 | Yes, as is | 3.3 V, TRIG D1, ECHO D2 |
| Plain HC-SR04 (5 V) | Yes, with a voltage divider | VCC to the **5 V rail**. TRIG straight to D1 (3.3 V is enough to trigger it). **ECHO through a divider**: ECHO → 1 kΩ → D2, and 2 kΩ from D2 to GND. Without the divider, its 5 V echo can damage the board. Some newer boards labeled just "HC-SR04" also run on 3.3 V; try that first |
| Float switch | Yes, as "water low" only | Wire it between a pin and GND, with `INPUT_PULLUP`. `readWaterPercent()` returns 100 when the float is up and 0 when it's down. The safety rule still works, but the dashboard only shows full or empty |
| Analog water-level strip (red board) | Only as "water low" | It measures only about 4 cm and corrodes. Mount it near the bottom, read it on A1 at 3.3 V, and power it only while reading |
| VL53L0X / VL53L1X time-of-flight (I²C) | Maybe | Library and code change, SDA/SCL on D4/D5. Test it on the water surface first; reflections can make it unreliable |

### Pump driver (Phase 2)

| Peter has | Works? | What changes |
|---|---|---|
| Logic-level MOSFET: IRLB8721, IRLZ44N, IRL540N, IRLZ34N | Yes, as is | Same wiring. Check the leg order in its datasheet (most are Gate, Drain, Source) |
| MOSFET module "D4184" / "AOD4184" | Yes | SIG to D3, its GND to GND, pump on the output terminals, 5 V on the input terminals. Most have no flyback diode, so add the 1N5819 across the pump |
| NPN transistor: 2N2222, PN2222, S8050, BC337 | Yes, for a small pump (up to about 300 mA) | Base through **1 kΩ** to D3, emitter to GND, collector to pump −. Keep the diode. A TIP120 also works but runs warm and loses about 1 V |
| Relay module | Yes, but slower and clicky | Check that it switches with 3.3 V on its input. Many are **active LOW** (LOW = on), so the firmware's pump output has to be inverted. The pump goes through the COM and NO contacts |
| Motor driver: L9110S, DRV8833, TB6612FNG | Yes | One channel drives the pump; 3.3 V logic is fine. An L298N works but loses about 2 V, so a 5 V pump runs weak |
| Non-logic-level MOSFET: IRF520 module, IRFZ44N, IRF540N | Avoid | At 3.3 V they don't turn fully on: the pump runs weak and the MOSFET heats up |

**Never power a pump straight from a GPIO pin.**

### Pump and power

| Peter has | What to do |
|---|---|
| 3–5 V submersible pump | As planned, from the 5 V rail |
| 6–12 V pump | Needs its own supply (a 9 V or 12 V adapter) with its GND joined to the station's GND. Never through the board's 5V pin. The driver is wired the same way |
| USB power bank | Any 5 V bank with ≥ 1 A. Some switch off when the current is low; if a station dies after about 30 s, use a wall adapter or the bank's low-current mode |
| LiPo battery on the XIAO | The XIAO's 5V pin only has 5 V when powered over USB, so a battery can't run a 5 V pump from that pin |

### Extra parts (light sensor, temperature/humidity sensor, buttons, buzzer, display)

These aren't needed. One could become a second sensor if the TA says "at least two sensors" means two per station. Adding one means a new JSON field. The IoT rule (`SELECT *`) stores every field automatically, but the website only shows the fields it knows. So agree on it with the team first, and keep the existing fields unchanged.

## 9. Software setup (Arduino IDE 2)

These are the versions on Rafael's Mac, where both sketches compile.

1. **Settings → Additional boards manager URLs**, one per line:
   ```
   https://files.seeedstudio.com/arduino/package_seeeduino_boards_index.json
   https://espressif.github.io/arduino-esp32/package_esp32_index.json
   ```
2. **Boards Manager:**
   - **Seeed nRF52 Boards** 1.1.13. **Not** "Seeed nRF52 mbed-enabled Boards": the station uses the Bluefruit library (`bluefruit.h`), which only the non-mbed package has.
   - **esp32** by Espressif, **version 3.3.13**. **Don't update to 4.x:** NimBLE-Arduino doesn't compile with it (`ble_npl_event` errors). If the IDE offers an update, decline it.
3. **Library Manager** (gateway only; the station needs no extra libraries):
   - NimBLE-Arduino 2.5.2
   - PubSubClient 2.8
   - ArduinoJson 7.x (7.4.3)
4. **Board selections:**
   - Station: **Seeed XIAO nRF52840** (or "Seeed XIAO nRF52840 Sense" if that's the board)
   - Gateway: **ESP32S3 Dev Module**, **Partition Scheme → Huge APP (3MB No OTA/1MB SPIFFS)** (the sketch is too big for the default). If the Serial Monitor stays blank, **USB CDC On Boot → Enabled**.
5. **macOS only:** the Seeed package's upload step calls `python`, which macOS doesn't have, so the build fails at the UF2 step. Fix it once by creating `platform.local.txt` in `~/Library/Arduino15/packages/Seeeduino/hardware/nrf52/1.1.13/` with this line:
   ```
   recipe.objcopy.uf2.pattern=/usr/bin/python3 "{runtime.platform.path}/tools/uf2conv/uf2_wrap.py" "{runtime.platform.path}/tools/uf2conv/uf2conv.py" "{build.board}" "{build.path}" "{build.source.path}" "{build.project_name}"
   ```
   Redo it if the package is reinstalled. Windows doesn't need this.
6. **Phone:** install **nRF Connect for Mobile** (Nordic Semiconductor).

**Uploading to the XIAO:** if the port disappears or an upload fails, double-press the reset button to put it into bootloader mode, then upload again.

## 10. Calibrating the soil sensor

Capacitive sensors read **higher when drier**. The firmware maps `SOIL_DRY` to 0 % and `SOIL_WET` to 100 %, using 12-bit readings (0–4095).

1. Upload the station sketch and open the Serial Monitor at 115200.
2. Sensor in open air: note the `raw=` value (typically around 2800–3300). That's `SOIL_DRY`.
3. Sensor in a glass of water, up to the line on the board, not over the electronics: note `raw=` (typically around 1100–1500). That's `SOIL_WET`.
4. Put both in `station/config.h` and upload again. Air should now read about 0 % and water about 100 %.

Every sensor is different, so calibrate each one, and redo it if a sensor is swapped. The defaults in `config.h` (3000 and 1200) are placeholders.

**Water level (Phase 2):** mount the HC-SR04P on the lid, facing down, with the full water line at least 3 cm below it (it can't see closer than about 2 cm). Measure the distance with the jar empty (`EMPTY_CM`) and full (`FULL_CM`). Empty should then read about 0 %, full about 100 %.

## 11. Checking BLE with nRF Connect

1. Power the station. The Serial Monitor shows `PLANT-01 started, advertising over BLE`.
2. In nRF Connect, **Scanner** tab: find **PLANT-01** and tap **Connect**.
3. Open the service `b04ee475-…`. Tap the notify icon (the down arrows) on the telemetry characteristic `0c360fcc-…`.
4. Switch the value view to **UTF-8** (text). A JSON reading arrives every 5 s.
5. **Disconnect** before testing with the gateway.

The Serial Monitor shows `gateway connected` and `gateway disconnected, reason 0x…` whenever anything connects, nRF Connect included.

## 12. Gateway

**What it does:**
- keeps Wi-Fi (a 2.4 GHz phone hotspot) and the MQTT connection to AWS IoT Core up, retrying every 5 s
- scans for stations that advertise the service UUID and whose name starts with `PLANT-`, and connects to up to two
- publishes each reading to `irrigation/<id>/telemetry`
- forwards each MQTT command on `irrigation/<id>/command` to that one station

**Serial Monitor** (115200): a status line every 10 s, for example `status: wifi=ok mqtt=ok stations=1 PLANT-01`. Other lines: `found PLANT-01, connecting`, `connected to PLANT-01 (MTU 247)`, `published irrigation/PLANT-01/telemetry {...}`.

**Secrets:** `gateway/secrets.h` holds the Wi-Fi name and password, the AWS endpoint, and the gateway's certificate and **private key**. It exists only on Rafael's laptop, is git-ignored, and is never sent through chat, email or GitHub. Peter's session must never ask for it, create a real one, or commit one. The AWS-connected gateway is uploaded from Rafael's laptop.

**Testing the gateway's BLE side without the secrets:**
1. Copy `gateway/secrets.example.h` to `gateway/secrets.h`, leaving the placeholders in.
2. Upload to the ESP32-S3.
3. Wi-Fi and MQTT stay `down`, which is expected, but the Serial Monitor should still show `found PLANT-01, connecting` and `connected to PLANT-01 (MTU 247)`, and the status line `stations=1 PLANT-01`.
4. Readings aren't printed or published while MQTT is down.
5. Delete this placeholder `secrets.h` afterwards so it can't be confused with the real one.

**`FAKE_READINGS`** in `gateway/config.h`: set it to `1` and the gateway publishes a fake PLANT-01 reading every 5 s while no station is connected. It's for testing AWS without a station (on Rafael's laptop, with the real secrets). It must be `0` for the video and the demo.

## 13. Phase 2 station behavior (agreed design, not built yet)

**Modes:**
- **Auto**, three states:
  - *Watching*: pump off, checking the soil.
  - *Dosing*: starts when soil < `soilMin` and water > 10 %. The pump runs for `doseSec` seconds.
  - *Soaking*: the pump is off for 2 minutes so the water reaches the sensor, then back to Watching.
- **Manual:** the pump is off until a `pump` command turns it on for `sec` seconds.
- A `pump` command switches the station to manual. `{"cmd":"mode","mode":"auto"}` hands control back to the sensor.

**Safety rules (both modes, enforced in the station firmware):**
- Water ≤ 10 % (or no echo from the HC-SR04P): the pump stays off and the red LED is on.
- At most 15 s per pump run.
- `doseSec` is limited to 1–15, `soilMin` to 0–100.

**LEDs:** blue (D8) on while the pump runs; red (D9) on when the water is low.

**Reporting:** a full reading every 5 s, and again right away after any change (pump on or off, mode, settings). The website shows the state the station **reports**, not the state it assumes, so this immediate report matters.

**Timing:** sensors and rules about 5 times a second. The firmware never blocks: no `delay()` in `loop()`.

**Done when:**
- Publishing `{"cmd":"pump","on":true,"sec":3}` to `irrigation/PLANT-02/command` from the AWS MQTT test client runs **only** PLANT-02's pump. Evan does this, since the console is in his account.
- `{"cmd":"mode","mode":"auto"}` brings back sensor control.
- Both stations' readings reach DynamoDB at the same time.

**Reconnect tests (record the results for the report):**
- A station unplugged for 30 s, then plugged back in: readings resume within about 10 s.
- Hotspot off for a minute: Wi-Fi reconnects, then MQTT.
- The phone's mobile data off while Wi-Fi stays up: MQTT drops, then reconnects and resubscribes, and a command still works afterwards.
- Gateway reset: everything comes back without touching the stations.

## 14. Interfaces (agreed by the whole team; don't change them without everyone agreeing)

This is `docs/interfaces.md` in the repo.

**BLE (station ↔ gateway)**

| Item | Value |
|---|---|
| Names | `PLANT-01`, `PLANT-02` (the gateway only connects to names starting with `PLANT-`) |
| Service | `b04ee475-168d-455e-b815-bfc12dccbb47` |
| Telemetry characteristic | `0c360fcc-a1fa-4951-808f-1bc7d79a6503`, notify + read |
| Command characteristic | `3116ec59-c25b-470f-b257-720b4eb163c2`, write |
| MTU | 247 (a reading is about 100 bytes) |

The station advertises the service UUID, and its name goes in the scan response (a 128-bit UUID and the name don't both fit in the advertisement).

**Telemetry JSON** (BLE notify, then MQTT, unchanged):
- Milestone: `{"id":"PLANT-01","soil":41,"mode":"auto","pump":0,"led":1,"soilMin":35}` (`led` 1 means dry)
- Phase 2: `{"id":"PLANT-01","soil":41,"water":72,"mode":"auto","pump":0,"soilMin":35,"doseSec":5}`

`id` must match the BLE name and the station ID registered on the website. The gateway takes the MQTT topic from `id` and skips readings whose `id` isn't letters, digits and `-`.

**Command JSON** (MQTT, then a BLE write to the station):
```
{"cmd":"mode","mode":"auto"}        {"cmd":"mode","mode":"manual"}
{"cmd":"pump","on":true,"sec":5}    {"cmd":"pump","on":false}
{"cmd":"settings","soilMin":35,"doseSec":5}
```

**MQTT topics:** `irrigation/{id}/telemetry` (gateway → AWS), `irrigation/{id}/command` (AWS → gateway).

## 15. Rules for this session

- **Secrets:** never ask for, print, paste or commit Wi-Fi passwords, AWS certificates or keys, `secrets.h`, `.env` or database strings. If a secret is needed, it's Rafael's job.
- **Interfaces:** keep the UUIDs, JSON field names and topics exactly as in section 14. The gateway, the AWS rule and the website all depend on them.
- **Hardware first:** never assume a part matches the planned kit. Identify it (section 5), and when it differs, use section 8. When unsure what a part is, ask Peter for a photo or the product link instead of guessing pins or voltages.
- **Toolchain:** stay on esp32 3.3.13 and the non-mbed Seeed package.
- **AWS:** Peter has no AWS access and doesn't need it. The MQTT test client and DynamoDB items are in Evan's account (region **us-east-2**, Ohio); ask Evan to check them or share his screen.
- **Code changes:** work on a branch and open a pull request for Rafael. Don't push to `main`. Pin and calibration changes for Peter's parts belong in `station/config.h`. Keep the comment style of the existing sketches: a short comment above each function saying what it does.
- **Problems log:** the report needs at least 5 challenges and 5 lessons learned, taken from `docs/log.md`. Every hardware problem and its fix goes there, or gets sent to Rafael, as a row: `| Nov 20 | Peter | what happened | the fix |`. Take photos of the wiring as things start working.
- **Electrical safety:** measure the rails before plugging parts in. Never connect 5 V to 3.3 V or to a GPIO pin. Never power the pump from a GPIO pin. Keep the electronics away from the water.

## 16. Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| No port shows up | Charge-only cable; try another. For the XIAO, double-press reset |
| Station build fails at the UF2 step: `python: command not found` | macOS fix in section 9, step 5 |
| `bluefruit.h: No such file` | The mbed Seeed package is selected; install and select **Seeed nRF52 Boards** |
| Gateway build fails with `ble_npl_event` errors | The esp32 package is 4.x; go back to 3.3.13 |
| Gateway build: sketch too big | Partition Scheme → Huge APP |
| Gateway Serial Monitor is blank | USB CDC On Boot → Enabled, or use the board's other USB port |
| `raw=` stays near 0 or 4095 | AOUT not on A0, or the sensor isn't powered from 3V3/GND |
| Soil % goes the wrong way, or stays at 0 or 100 | `SOIL_DRY`/`SOIL_WET` not calibrated for this sensor (section 10) |
| PLANT-01 doesn't appear in nRF Connect | Not advertising: check the Serial Monitor for the "started" line, and reset the board |
| The gateway never finds the station | nRF Connect is still connected (one connection only), the station is out of range, or `DEVICE_ID` doesn't start with `PLANT-` |
| `MQTT failed, state -2` | TLS or network: wrong endpoint or certificates, or the hotspot has no internet. Rafael's side |
| Wi-Fi never connects | The hotspot must be 2.4 GHz (iPhone: Maximize Compatibility on), and the name and password in `secrets.h` must match exactly |
| The board resets when the pump starts | The 470 µF capacitor or the diode is missing or backwards, or the power supply is too weak (≥ 1 A) |
| The pump never stops | MOSFET legs swapped, or the 10 kΩ gate pull-down is missing |

---

## Appendix: the station files (copy as of commit 912474f)

Once Peter has repo access, the repo version wins.

### `station/config.h`

```cpp
// station/config.h: settings for ONE plant station. For the second station, change DEVICE_ID
// and redo the calibration. Pins are for the Seeed XIAO nRF52840.
#pragma once

#define DEVICE_ID "PLANT-01"   // also the BLE name the gateway looks for

// BLE UUIDs from docs/interfaces.md (the same on every station and in the gateway)
#define SERVICE_UUID   "b04ee475-168d-455e-b815-bfc12dccbb47"
#define TELEMETRY_UUID "0c360fcc-a1fa-4951-808f-1bc7d79a6503"
#define COMMAND_UUID   "3116ec59-c25b-470f-b257-720b4eb163c2"

// Wiring
const int SOIL_PIN = A0;   // soil sensor AOUT
const int LED_PIN  = D8;   // LED through a 330 Ω resistor to GND

// Calibration: run the sketch, then copy the "raw" values from the Serial Monitor.
// SOIL_DRY = raw value with the sensor in open air; SOIL_WET = raw value in a glass of water.
const int SOIL_DRY = 3000;
const int SOIL_WET = 1200;

// Automatic rule: below this soil %, the LED turns on ("needs water")
const int SOIL_MIN = 35;

// How often to read the sensor and send a reading
const unsigned long REPORT_MS = 5000;
```

### `station/station.ino`

```cpp
// station.ino: plant station firmware for the Seeed XIAO nRF52840
// (Arduino IDE board package "Seeed nRF52 Boards", board "Seeed XIAO nRF52840").
//
// Milestone version: every 5 s it reads the soil sensor, applies the automatic rule
// (LED on when the soil is drier than SOIL_MIN), and sends the reading to the gateway
// over BLE as JSON. Phase 2 adds the water-level sensor, the pump and commands.
#include <bluefruit.h>
#include "config.h"

BLEService        irrigation(SERVICE_UUID);
BLECharacteristic telemetry(TELEMETRY_UUID);   // station → gateway (notify)
BLECharacteristic command(COMMAND_UUID);       // gateway → station (write)

int soil = 0;              // last soil reading, 0–100 %
int rawSoil = 0;           // last raw ADC value, for calibration
bool ledState = false;        // output state that gets reported
unsigned long lastReport = 0;

// Reads the soil sensor and converts it to %. Capacitive sensors read HIGHER when drier,
// so SOIL_DRY maps to 0 % and SOIL_WET to 100 %.
int readSoilPercent() {
  rawSoil = analogRead(SOIL_PIN);
  return constrain(map(rawSoil, SOIL_DRY, SOIL_WET, 0, 100), 0, 100);
}

// Called by Bluefruit when the gateway writes a command. The milestone only logs it;
// Phase 2 parses the JSON and changes the mode or the pump.
void onCommand(uint16_t conn, BLECharacteristic* chr, uint8_t* data, uint16_t len) {
  Serial.print("command received: ");
  Serial.write(data, len);
  Serial.println();
}

void onConnect(uint16_t conn) {
  Serial.println("gateway connected");
}

void onDisconnect(uint16_t conn, uint8_t reason) {
  Serial.print("gateway disconnected, reason 0x");
  Serial.println(reason, HEX);   // advertising restarts on its own
}

// Sets up the BLE service and starts advertising as DEVICE_ID
void setupBle() {
  Bluefruit.configPrphBandwidth(BANDWIDTH_MAX);   // allows a 247-byte MTU; must come before begin()
  Bluefruit.begin();
  Bluefruit.setName(DEVICE_ID);
  Bluefruit.Periph.setConnectCallback(onConnect);
  Bluefruit.Periph.setDisconnectCallback(onDisconnect);

  irrigation.begin();

  telemetry.setProperties(CHR_PROPS_READ | CHR_PROPS_NOTIFY);
  telemetry.setPermission(SECMODE_OPEN, SECMODE_NO_ACCESS);
  telemetry.setMaxLen(200);
  telemetry.begin();

  command.setProperties(CHR_PROPS_WRITE | CHR_PROPS_WRITE_WO_RESP);
  command.setPermission(SECMODE_NO_ACCESS, SECMODE_OPEN);
  command.setMaxLen(200);
  command.setWriteCallback(onCommand);
  command.begin();

  Bluefruit.Advertising.addFlags(BLE_GAP_ADV_FLAGS_LE_ONLY_GENERAL_DISC_MODE);
  Bluefruit.Advertising.addService(irrigation);   // the gateway finds stations by this UUID
  Bluefruit.ScanResponse.addName();               // the name doesn't fit next to a 128-bit UUID
  Bluefruit.Advertising.restartOnDisconnect(true);
  Bluefruit.Advertising.start(0);                 // advertise forever
}

// Sends one JSON reading to the gateway and prints it for the Serial Monitor.
// Format: docs/interfaces.md ("led" is the milestone's output; Phase 2 adds water and pump).
void sendTelemetry() {
  char buf[160];
  int n = snprintf(buf, sizeof buf,
                   "{\"id\":\"%s\",\"soil\":%d,\"mode\":\"auto\",\"pump\":0,\"led\":%d,\"soilMin\":%d}",
                   DEVICE_ID, soil, ledState ? 1 : 0, SOIL_MIN);

  Serial.print("raw=");
  Serial.print(rawSoil);
  Serial.print("  ");
  Serial.println(buf);

  if (Bluefruit.connected()) {
    telemetry.notify(buf, n);
  }
}

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);   // 0–4095
  pinMode(LED_PIN, OUTPUT);
  setupBle();
  Serial.println(DEVICE_ID " started, advertising over BLE");
}

void loop() {
  if (millis() - lastReport >= REPORT_MS) {
    lastReport = millis();
    soil = readSoilPercent();
    ledState = soil < SOIL_MIN;                     // automatic rule: dry soil → LED on
    digitalWrite(LED_PIN, ledState ? HIGH : LOW);
    sendTelemetry();
  }
}
```

Save both files in a folder named `station/` (the Arduino IDE needs the folder name to match `station.ino`).
