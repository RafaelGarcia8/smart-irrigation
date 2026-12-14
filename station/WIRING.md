# Station wiring

One sketch (`station.ino`) runs on both stations. `config.h` picks which one with `STATION_SELECT`:

| `STATION_SELECT` | Station | Board | Arduino IDE board |
|---|---|---|---|
| 1 (default) | PLANT-01, temperature | nice!nano v2 | Adafruit Feather nRF52840 Express |
| 2 | PLANT-02, soil | nice!nano v2 | Adafruit Feather nRF52840 Express |
| 3 | PLANT-02, soil | Seeed XIAO nRF52840 | Seeed XIAO nRF52840 |

Libraries: **ArduinoJson** 7 (both), **DHT sensor library** by Adafruit (temperature station; let the
IDE also install "Adafruit Unified Sensor").

## Safety rules (read first)

- **Never join the 3.3 V and 5 V rails.** The board's 3.3 V (nice!nano `VCC`, XIAO `3V3`) only powers
  the sensors and nothing else. The 5 V rail of the breadboard power module only powers the motor.
- **Common ground only:** connect the power module's GND to the board's GND. That is the only wire
  between the two power systems.
- **The motor never connects to a GPIO pin** or to the board's 3.3 V. A GPIO only drives the
  transistor's base through a resistor.
- Sensors get **3.3 V, never 5 V**: their outputs go to the nRF52840's pins, which are not 5 V tolerant.
- Unplug USB and the power module before rewiring. Check the power module's two rail jumpers
  before switching it on (the motor's rail on 5 V; don't use the other rail at all).
- Keep water away from the board and breadboard; only the probe's lower part goes into the soil.

## PLANT-01: temperature station (as built)

nice!nano v2 + blue DHT11 + red LED. With the Feather board selected, use the Feather pin numbers:

| Part | nice!nano pad | Feather pin | In `config.h` |
|---|---|---|---|
| DHT11 data | 008 (P0.08) | 12 | `DHT_PIN` |
| Red LED anode (long leg); cathode → 330 Ω → GND | 006 (P0.06) | 11 | `LED_PIN` |
| DHT11 + (VCC) | VCC | — | powered only while pin 25 (P0.13) is HIGH: `VCC_EN_PIN`, `VCC_ON_LEVEL` |
| DHT11 −, LED resistor | GND | — | |

Steps:
1. DHT11 module: `+` → nice!nano **VCC**, `−` → **GND**, `S`/`DATA` → pad **008**. (A bare 4-pin DHT11
   also needs 10 kΩ from DATA to VCC; the 3-pin module has it built in.) Never RAW or 5 V.
2. Red LED: long leg → pad **006**; short leg → 330 Ω → GND.
3. Upload with `STATION_SELECT 1`. Serial Monitor (115200) shows a JSON line every 5 s with real
   `temp`/`hum`. "DHT read failed" every time = no power or a bad data wire: measure VCC→GND
   (3.3 V expected; 0 V → set `VCC_ON_LEVEL` to `LOW`, see `docs/peter-board-tasks.md` task 1a).
4. Test: warm the sensor above `tempMax` (28 °C by default) → LED on, `"led":1,"pump":1`.

Optional fan on PLANT-01: build the motor driver below, connect its 1 kΩ base resistor to a free
pad (011 = Feather pin 23) and set `FAN_PIN = 23`. The fan then runs whenever the LED is on.

## PLANT-02: soil station from the ELEGOO kit parts

Parts: water-level sensor module (used pushed into the soil as a moisture probe), DC motor + fan blade
(stands in for the pump), PN2222 NPN transistor, 1N4007 diode, 1 kΩ + 10 kΩ resistors, blue LED +
220 Ω, red LED + 330 Ω (220 Ω also fine), breadboard power-supply module (5 V), jumper wires.

Pins (**Rafael: confirm the pads on the board before powering up**):

| Part | nice!nano pad (`STATION_SELECT 2`) | Feather pin | XIAO (`STATION_SELECT 3`) |
|---|---|---|---|
| Probe `S` (analog out) | 002 (P0.02, AIN0) | A4 | A0 |
| PN2222 base via 1 kΩ | 011 (P0.11) | 23 | D3 |
| Blue LED (pump running) via 220 Ω | 008 (P0.08) | 12 | D8 |
| Red LED (soil dry) via 330 Ω | 006 (P0.06) | 11 | D9 |
| Probe `+` | VCC (switched by pin 25) | — | 3V3 |
| Probe `−`, LED resistors, PN2222 emitter, power module GND | GND | — | GND |

Only three nice!nano pads can read analog: **002 (A4), 029 (A6), 031 (A7)**. If 002 is taken, use one
of the other two and change `SOIL_PIN`. Feather A0–A3 are not on any nice!nano pad. If pad 011 doesn't
switch, pad 024 is the other free choice (Feather pin 1; set `PUMP_PIN = 1`).

### Steps

1. **Rails.** Plug the power module into the breadboard. Set the jumper of the rail you'll use to
   **5 V**. Run a wire from that rail's **GND** to the board's **GND** (common ground). Nothing else
   from the module touches the board.
2. **LEDs.** Blue LED long leg → blue pin, short leg → 220 Ω → GND. Red LED long leg → red pin,
   short leg → 330 Ω → GND.
3. **Probe.** `+` → nice!nano VCC (or XIAO 3V3), `−` → GND, `S` → the analog pin. Push the probe into
   the soil up to the line of its traces, not deeper (keep the header pins dry).
4. **Motor driver** (PN2222, flat face toward you, legs down: **E B C** left to right; check the kit's
   datasheet if unsure):
   - Emitter (E) → GND.
   - Base (B) → **1 kΩ** → the pump pin. Also **10 kΩ from base to GND** so the motor stays off
     while the board boots.
   - Collector (C) → one motor wire. The other motor wire → **5 V rail**.
   - **1N4007 across the motor**: the striped end (cathode) to the 5 V side, the other end to the
     collector side. It absorbs the motor's voltage spike when it switches off; backwards, it shorts
     the 5 V rail when the motor runs.
5. **Check before power:** no wire between the 5 V rail and VCC/3V3 or any GPIO; module GND joined
   to board GND; diode stripe toward 5 V.
6. Upload with `STATION_SELECT 2` (nice!nano) or `3` (XIAO). Switch the power module on.
7. **Pump test:** with the website or nRF Connect, send `{"cmd":"pump","on":true,"sec":3}`: the motor and
   the blue LED run for 3 s, the station reports `"pump":1` then `"pump":0` and `"mode":"manual"`.
   Send `{"cmd":"mode","mode":"auto"}` to go back to automatic.

If the motor only twitches, the transistor isn't getting enough base current or the 5 V rail sags:
check the 1 kΩ (brown-black-red) and the module's supply (use its barrel jack or USB, not a weak 9 V).

## Calibrate the soil probe

The water-level module reads **higher when wetter**. The firmware maps `SOIL_DRY_RAW` → 0 % and
`SOIL_WET_RAW` → 100 %, so the two numbers must come from your own probe and soil.

1. Upload, open the Serial Monitor at 115200. Each line starts with `raw=…` (0–4095).
2. **Dry air:** hold the probe in the air. Note `raw` (should be near 0; if it's high, check the wiring).
3. **Dry soil:** push it into dry soil, wait 10 s, note `raw`. This is `SOIL_DRY_RAW`.
4. **Wet soil:** water the soil well, wait a minute, note `raw`. This is `SOIL_WET_RAW`.
5. Put both numbers in `config.h` (they must differ), upload again. Dry soil should now read about 0 %,
   wet soil about 100 %.
6. Pick `SOIL_MIN_DEFAULT` (35 % by default) between the two, so that dry soil triggers a dose.
   It can also be changed from the website (`soilMin`).

The probe's traces corrode when they sit powered in wet soil for days; that's fine for the demo.
