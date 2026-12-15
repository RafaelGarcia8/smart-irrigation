# Room node build guide (two-room smart ventilation)

Two boards, **the same circuit on each**, one sketch (`station/station.ino`). Build this guide
twice. The only difference between the two boards is the line `#define ROOM 1` (or `2`) near the
top of `station/config.h`, which sets the device ID:

| | Room 1 (`PLANT-01`, `ROOM 1`) | Room 2 (`PLANT-02`, `ROOM 2`) |
|---|---|---|
| Sensor | DHT11 module: temperature + humidity | same |
| Output | one LED that stands in for the fan (lit = the fan would be running) | same |
| Status LED | lit while the node is in MANUAL mode | same |

There is no motor, transistor, servo or separate power supply in the built system: everything
runs from the board's USB power at 3.3 V. (The firmware can also drive a motor, a thermistor and
a servo; see "Optional hardware the firmware also supports" at the end.)

Board: nRF52840 Pro Micro (nice!nano v2 compatible). Arduino IDE: board package **Adafruit nRF52**
(1.7.0), board **Adafruit Feather nRF52840 Express**. Libraries: **ArduinoJson** 7 and **DHT sensor
library** by Adafruit (let the IDE add "Adafruit Unified Sensor").

## Safety rules (read first)

1. **Only 3.3 V ever touches a board pin.** The board's pads are not 5 V tolerant. The DHT11 is
   powered from pad `031` (3.3 V, switched on by the sketch), never from 5 V or `RAW`/`B+`.
2. **Every LED has its own series resistor** (220–330 Ω). An LED wired straight from a pad to
   `GND` can damage the pad.
3. **Unplug USB before moving any wire.**

**Breadboard power rails.** On a full-size (830-point) breadboard the `+` and `−` rails are often
split in the middle: the red and blue lines stop halfway. A part grounded on the far half of a
rail then has no ground, which is why our LEDs stayed dark at first. Put a short jumper across
the gap in each `−` rail you use.
4. **Check the DHT11's `+` and `−` before plugging USB in.** The pin order differs between
   module makers, so read the labels printed on the module's PCB.

## Pins used (same pads on both boards)

**Find each pad by the label printed next to it, never by counting pins from the end.** Some
nRF52840 Pro Micro clones (they still show up over USB as `nice_nano`) have **13 pins per side**,
not 12: an extra battery pin (`B+` on one side, `B−` on the other) sits at the USB end. On those
boards every pad is one hole further from the USB connector than on a 12-pin nice!nano, so a wire
placed by position lands one pad off (for example the DHT11's power on `RST` and its data on
`006`), and the sensor read fails. The pad names and the Arduino pin numbers are the same on both.

| Signal | Pad label on the board | nRF name | Arduino pin | Name in `config.h` |
|---|---|---|---|---|
| Sensor power (3.3 V out), Room 1 | `031` (the sketch drives it HIGH; the DHT11 draws under 3 mA) | P0.31 | 21 | `SENSOR_PWR_PIN` |
| Sensor power, Room 2 | `029` (driven HIGH) | P0.29 | 20 | `SENSOR_PWR_PIN` |
| Spare sensor ground, Room 2 (nothing connected as built) | `115` (driven LOW) | P1.15 | 3 | `SENSOR_GND_PIN` |
| Ground | `GND` | — | — | — |
| DHT11 data | `002` | P0.02 | 18 | `DHT_PIN` |
| Output LED (the "fan") | `006` | P0.06 | 11 | `OUTPUT_PIN` |
| Status LED | `011` | P0.11 | 23 | `STATUS_LED_PIN` |

Leave pad `004` alone (battery measurement on the nice!nano) and keep `115`, `009`, `010` free.

## Parts (per room)

- nRF52840 Pro Micro board on a breadboard, USB **data** cable
- DHT11 Temperature and Humidity Module (3 pins, on a small PCB)
- 2 LEDs, ideally of different colours: one output ("fan") LED and one status LED
- 2 resistors of 220–330 Ω, one per LED
- Jumper wires

## Stage 1: DHT11

1. Everything unplugged. Put the board on the breadboard across the centre gap.
2. DHT11 module. Wire by the labels printed on its PCB, never by pin position: the order differs
   between makes (the ELEGOO kit module is `S`, `+`, `−`; the replacement modules we bought are
   `+`, `out`, `−`, with data in the middle):
   - `+` / VCC → board pad **`031`** (not the `VCC` pad: on our clone boards it gave no usable power)
   - `−` → board **`GND`**
   - `out` / `S` (data) → board pad **`002`** (not `008`: with the DHT11 on `008` the board would
     not start up on USB)
   **Room 2 uses pad `029` for the sensor's `+`** instead of `031`; everything else is the same
   (`out` → pad **`002`**, `−` → **`GND`**). With `#define ROOM 2` the sketch drives `029` HIGH.
   (The sketch also holds pad `115` LOW so that a module could be plugged in beside the board
   without jumpers, `+` on `029`, `out` on `002`, `−` on `115`. We tried that layout and did not
   get it working, so it is not the documented build.) Push the module fully in: a poorly seated
   module gives no readings.
3. In `config.h` set `#define ROOM 1` for the Room 1 board or `#define ROOM 2` for the Room 2
   board. Upload (if the board doesn't show up, double-tap its reset to enter the bootloader). If an
   upload reports success but the old program keeps running (our Room 2 board did this),
   double-tap reset and copy the build's UF2 file onto the `NICENANO` drive instead.
4. **Test.** Open the Serial Monitor (115200). You should see once (with `PLANT-02` on the Room 2
   board):
   ```
   PLANT-01 started, advertising over BLE
   sensor: DHT11 (temp + hum)
   output: fan (LED)
   ```
   and then, every 5 seconds, a line like
   ```
   {"id":"PLANT-01","temp":23,"hum":41,"mode":"auto","fan":0,"out":"fan","tempMax":26,"humMax":60}
   ```
   with believable `temp` and `hum` (the numbers above only show the format). If instead it
   prints `DHT read failed ...` and `"temp":null,"hum":null` every time: check that the `+` wire is on the pad labelled `031` and the data wire on the pad labelled `002`
   (with a multimeter, `031` to `GND` should read about 3.3 V). An occasional
   `DHT read failed` line is normal: the sketch retries, and the reading only goes to `null`
   after several failed samples in a row.

**If the board drops off USB when the sensor is connected.** If the board disappears from USB (the serial port vanishes
and the Serial Monitor stops) the moment the module's power wires are connected, and comes back
when the module or its ground wire is removed, first check the `+`/`−` order and that the wires are on pads `031` and `002`. We saw exactly this
with the sensor on the `VCC` pad and pad `008`, and moving it to `031` and `002` cured it
(`docs/log.md`, Dec 14 and 15). Only if it still happens on the right pads is the module
shorted inside: replace it.

## Stage 2: output LED (stands in for the fan)

5. Unplug. LED long leg → pad **`006`**; short leg → **220–330 Ω** → `GND`.
6. **Test.** Plug in. The LED is off. Breathe on the DHT11 for a few seconds so the humidity
   passes 60 %: the Serial Monitor prints `fan ON`, the JSON shows `"fan":1` and the LED lights.
   When the humidity is back at 55 % or less **and** the temperature is 25 °C or less, it prints
   `fan OFF` and the LED goes out. (In a room warmer than 25 °C the LED stays on: raise the limit
   with `{"cmd":"settings","tempMax":30}`, see "Testing the commands", to watch it switch off.)

## Stage 3: status LED

7. Unplug. LED long leg → pad **`011`**; short leg → **220–330 Ω** → `GND`.
8. **Test.** Plug in. The LED is off (the node starts in AUTO). It lights when the node is put in
   MANUAL (stage 4, or the website's manual switch). Quick check without BLE: temporarily move
   the LED's long leg to pad `031`: it should light; move it back.

## Stage 4: commands

9. See "Testing the commands" below. Then build the second board the same way with the other
   `ROOM` value.

---

## Testing the commands (nRF Connect on a phone, or the website)

Connect to `PLANT-01` or `PLANT-02`, enable notifications on the telemetry characteristic
(`0c360fcc-…`), and write text to the command characteristic (`3116ec59-…`). Both rooms behave
the same:

| Write | What the node does |
|---|---|
| `{"cmd":"fan","on":true}` | output LED on, status LED on, `"mode":"manual","fan":1` |
| `{"cmd":"fan","on":false}` | output LED off, still manual (status LED stays on) |
| `{"cmd":"mode","mode":"auto"}` | status LED off, sensor rule applied at once |
| `{"cmd":"settings","tempMax":24,"humMax":55}` | both thresholds change (either one can be sent alone) |

Each accepted command is answered by a new telemetry line straight away, and the Serial Monitor
prints `command received: ...`. A bad command prints `command ignored: ...` and changes nothing.

Disconnect nRF Connect afterwards: a node accepts one connection, and the gateway needs it.

---

## Optional hardware the firmware also supports

None of this is part of the built system and none of it has been run on our hardware; the code
paths compile. The website needs no change for any of them, because it follows what each node
reports (`out`, and whether `hum` is present).

**A real fan motor instead of the output LED (either room, no firmware change).** Pad `006` can
only supply a signal, never motor current, so the motor needs its own 5 V supply and a transistor:

- pad `006` → 1 kΩ → base of a PN2222 (or 2N2222A; the base is the middle leg), and 10 kΩ from the
  base to ground so the motor stays off while the board boots
- emitter → ground; collector → one motor wire; the other motor wire → the separate 5 V supply
- a 1N4007 diode across the motor, striped end toward 5 V (it absorbs the spike when the motor
  switches off; never run the motor without it)
- join the 5 V supply's ground to a board `GND` pad. **Nothing from the 5 V side may touch any
  other board pad, and never join 5 V to `VCC`.**

**A thermistor instead of the DHT11 (Room 2 only).** In `config.h` set
`#define ROOM2_SENSOR SENSOR_NTC`. Wire `VCC` → 10 kΩ → pad `002` and pad `002` → 10 kΩ NTC
thermistor → `GND` (`THERM_PIN`, Arduino pin 18). The node then reports temperature only: no
`hum`, no `humMax`, and the auto rule uses temperature alone. The constants (`THERM_BETA`,
`THERM_R_NOMINAL`, `THERM_OFFSET_C`) are in `config.h`; the Serial Monitor names a shorted or
unplugged thermistor.

**A servo vent flap instead of the output LED (Room 2 only).** In `config.h` set
`#define ROOM2_OUTPUT OUTPUT_VENT`. SG90: brown → ground, red → a separate 5 V supply (ground
joined to the board, as for the motor), orange (signal) → pad `006`. The node reports
`"out":"vent"`, prints `vent OPEN` / `vent CLOSED`, and moves between `VENT_CLOSED_ANGLE` and
`VENT_OPEN_ANGLE`. Do not install a Servo library: the sketch makes the pulse with the board
package's hardware PWM.
