# Room node wiring (two-room smart ventilation)

Both rooms are the same circuit and run the same sketch. The only difference is `DEVICE_ID` in
`config.h`: `"PLANT-01"` for room 1, `"PLANT-02"` for room 2.

Board: nice!nano v2, built in the Arduino IDE as **Adafruit Feather nRF52840 Express**. Pin numbers
in `config.h` are Feather numbers; the nice!nano's printed pad label is shown next to each.
Libraries: **ArduinoJson** 7, **DHT sensor library** by Adafruit (let the IDE add "Adafruit Unified Sensor").

## Safety rules (read first)

- **Never join the 3.3 V and 5 V rails.** The nice!nano's `VCC` (3.3 V) powers only the DHT11.
  A real fan's 5 V comes from a separate rail (breadboard power module) and touches nothing else.
- **Common ground only:** the 5 V supply's GND joins the board's GND; that's the only link.
- **A fan or motor never connects to a GPIO pin** or to `VCC`. The pin only drives a transistor
  through a resistor.
- The DHT11 gets 3.3 V, never RAW or 5 V (its data line goes to a pin that isn't 5 V tolerant).
- Unplug USB and the power module before rewiring.

## The circuit (build it once per room)

| Part | nice!nano pad | Feather pin | In `config.h` |
|---|---|---|---|
| DHT11 data (`S`/`DATA`) | 008 (P0.08) | 12 | `DHT_PIN` |
| DHT11 `+` | VCC (on while pin 25 / P0.13 is HIGH) | 25 | `VCC_EN_PIN`, `VCC_ON_LEVEL` |
| Fan output: red LED (stands in for the fan) → 330 Ω → GND | 006 (P0.06) | 11 | `FAN_PIN` |
| Mode LED (lit in MANUAL) → 220–330 Ω → GND | 011 (P0.11) **confirm** | 23 | `MODE_LED_PIN` |
| DHT11 `−`, LED resistors | GND | — | |

If pad 011 isn't usable on your board, pad 024 (P0.24) is the other free one: set `MODE_LED_PIN = 1`.

### Room 1 (PLANT-01): steps

1. **DHT11 module:** `+` → **VCC**, `−` → **GND**, `S` → pad **008**. (A bare 4-pin DHT11 also needs
   10 kΩ from DATA to VCC; the 3-pin module has it built in.)
2. **Fan LED:** red LED long leg → pad **006**, short leg → 330 Ω → GND. (This is the milestone LED,
   already wired on PLANT-01.)
3. **Mode LED:** a second LED (e.g. blue or green) long leg → pad **011**, short leg → 220–330 Ω → GND.
4. `config.h`: `#define DEVICE_ID "PLANT-01"`. Upload.
5. Serial Monitor at 115200: a JSON line every 5 s with real `temp` and `hum`. "DHT read failed" every
   time = no power or a bad data wire: measure VCC→GND (3.3 V expected; 0 V → set `VCC_ON_LEVEL` to
   `LOW`, see `docs/peter-board-tasks.md` task 1a).
6. Test: warm the sensor to `tempMax` (26 °C) or breathe on it until `hum` reaches `humMax` (60 %):
   the fan LED turns on and the JSON shows `"fan":1`. It turns off when temp ≤ 25 °C **and** hum ≤ 55 %.

### Room 2 (PLANT-02): steps

Same parts, same pads, same steps 1–3 and 5–6 on the second board. In step 4 set
`#define DEVICE_ID "PLANT-02"` before uploading. Nothing else changes.

## Optional: a real 5 V fan instead of the fan LED

Same pin (`FAN_PIN`, pad 006); the LED can stay in parallel as an indicator.

1. Breadboard power module on the breadboard, one rail's jumper on **5 V**. Its GND → board GND.
2. **PN2222** (flat face toward you, legs down: E B C; check the datasheet if unsure):
   - Emitter → GND.
   - Base → **1 kΩ** → pad 006. Plus **10 kΩ from base to GND** so the fan stays off while booting.
   - Collector → fan `−`. Fan `+` → **5 V rail**.
3. **1N4007 across the fan**: striped end (cathode) to the 5 V side, other end to the collector.
   It absorbs the motor's switch-off spike; backwards, it shorts the 5 V rail.
4. Check before power: no wire between 5 V and VCC or any pad; GNDs joined; diode stripe toward 5 V.

## Testing the commands (nRF Connect or the website)

Write to the command characteristic (`3116ec59-…`), and watch the telemetry notifications:
- `{"cmd":"fan","on":true}` → fan on, mode LED on, `"mode":"manual","fan":1`
- `{"cmd":"mode","mode":"auto"}` → mode LED off, the rule is applied immediately
- `{"cmd":"settings","tempMax":24,"humMax":55}` → new thresholds in the next reading (sent at once)

Disconnect nRF Connect afterward: a node accepts one connection, and the gateway needs it.
