# Room node build guide (two-room smart ventilation)

Two boards, two different circuits, **one sketch** (`station/station.ino`). The line
`#define ROOM 1` (or `2`) near the top of `station/config.h` picks the room:

| | Room 1 (`PLANT-01`, `ROOM 1`) | Room 2 (`PLANT-02`, `ROOM 2`) |
|---|---|---|
| Sensor | DHT11 module: temperature + humidity | NTC thermistor: temperature only |
| Output | DC motor with fan blade, switched by a PN2222 | SG90 servo moving a vent flap |
| Status LED | lit while the node is in MANUAL mode | same |

Board: nRF52840 Pro Micro (nice!nano v2 compatible). Arduino IDE: board package **Adafruit nRF52**
(1.7.0), board **Adafruit Feather nRF52840 Express**. Libraries: **ArduinoJson** 7 and, for room 1,
**DHT sensor library** by Adafruit (let the IDE add "Adafruit Unified Sensor"). Room 2 needs no
extra library (do not add a Servo library; the sketch drives the servo with the board package's
own hardware PWM).

Parts are named as in the ELEGOO "Most Complete Starter Kit" (UNO R3 Project kit).

## Safety rules (read first)

1. **Only 3.3 V ever touches a board pin.** The board's pads are not 5 V tolerant. The sensors are
   powered from the board's `VCC` pad (3.3 V), never from 5 V or `RAW`/`B+`.
2. **Never join the 3.3 V and 5 V rails.** No wire from `VCC` to the 5 V rail, ever. The 5 V rail
   feeds only the motor (room 1) or the servo's red wire (room 2).
3. **The motor and the servo are never powered from the board** (not from `VCC`, not from a pin).
   The board's 3.3 V regulator is tiny; a motor would brown it out or damage it. Their power comes
   from the kit's **Power Supply Module** set to 5 V.
4. **Shared ground.** The power module's GND (−) rail is joined to a board `GND` pad with one
   wire. That is the only connection between the two supplies besides the one signal wire.
5. **Unplug USB and switch the power module off before moving any wire.**
6. The Power Supply Module plugs onto both long rails of the breadboard. Set **both** of its
   jumpers to **5V** (or the unused side to OFF), and from then on treat the red rails as
   **5 V only**. Because of rule 2, the board's `VCC` is wired with a jumper to a normal row in
   the middle of the breadboard, never to a red rail.

## Pins used (same pads on both boards)

**Find each pad by the label printed next to it, never by counting pins from the end.** Some
nRF52840 Pro Micro clones (they still show up over USB as `nice_nano`) have **13 pins per side**,
not 12: an extra battery pin (`B+` on one side, `B−` on the other) sits at the USB end. On those
boards every pad is one hole further from the USB connector than on a 12-pin nice!nano, so a wire
placed by position lands one pad off (for example the DHT11's power on `RST` and its data on
`006`), and the sensor read fails. The pad names and the Arduino pin numbers are the same on both.

| Signal | Pad label on the board | nRF name | Arduino pin | Name in `config.h` | Room |
|---|---|---|---|---|---|
| Sensor power (3.3 V out) | `VCC` (switched on by the sketch through P0.13 = pin 25, which has no pad) | P0.13 | 25 | `VCC_EN_PIN` | both |
| Ground | `GND` | — | — | — | both |
| Status LED | `011` | P0.11 | 23 | `STATUS_LED_PIN` | both |
| Output signal | `006` | P0.06 | 11 | `OUTPUT_PIN` | 1: to the PN2222 (or LED); 2: servo signal |
| DHT11 data | `008` | P0.08 | 12 | `DHT_PIN` | 1 |
| Thermistor divider | `002` | P0.02 (AIN0) | 18 (A4) | `THERM_PIN` | 2 |

Leave pad `004` alone (battery measurement on the nice!nano) and keep `115`, `009`, `010` free.

---

## Room 1 (PLANT-01): DHT11 + motor fan

### Parts

- nRF52840 Pro Micro board on a breadboard, USB cable
- DHT11 Temperature and Humidity Module (3 pins, on a small PCB)
- 1 LED (any colour) + 1 × 220 Ω resistor: status LED
- 3–6 V DC motor + fan blade
- PN2222 NPN transistor, 1N4007 diode, 1 × 1 kΩ resistor, 1 × 10 kΩ resistor
  - A **2N2222A** in the same black TO-92 case works the same way. A few 2N2222A parts have the
    legs in the opposite order (C-B-E instead of E-B-C); the base is in the middle either way, so
    if the motor never spins, unplug power and turn the transistor around 180°.
  - The **1N4007** is a small black cylinder with a silver band on one end and two wire legs. It is
    not the tilt switch (a metal can that rattles) or a capacitor. **Do not power the motor without
    it**: use the LED in stage 3a until you have the diode.
- Power Supply Module + its 9 V adapter (or the 9 V battery and snap lead)
- Optional, for testing before the motor is wired: 1 red LED + 1 × 330 Ω resistor
- Jumper wires

### Stage 1: sensor

1. Everything unplugged. Put the board on the breadboard across the centre gap.
2. DHT11 module (read the labels printed on its PCB; ELEGOO's is `S`, middle pin, `−`):
   - middle pin (`+` / VCC) → board **`VCC`**
   - `−` → board **`GND`**
   - `S` (signal) → board pad **`008`**
3. In `config.h` check `#define ROOM 1`. Upload (if the board doesn't show up, double-tap its
   reset to enter the bootloader).
4. **Test.** Open the Serial Monitor (115200). You should see once:
   ```
   PLANT-01 started, advertising over BLE
   sensor: DHT11 (temp + hum)
   output: fan (motor driver or LED)
   ```
   and then, every 5 seconds, a line like
   ```
   {"id":"PLANT-01","temp":23,"hum":41,"mode":"auto","fan":0,"out":"fan","tempMax":26,"humMax":60}
   ```
   with believable `temp` and `hum`. If instead it prints `DHT read failed ...` and
   `"temp":null,"hum":null` every time: measure `VCC` to `GND` with the multimeter (3.3 V
   expected; if 0 V, set `VCC_ON_LEVEL` to `LOW` in `config.h` and upload again), then check the
   `S` wire.

### Stage 2: status LED

5. Unplug. LED long leg → pad **`011`**; LED short leg → **220 Ω** → `GND`.
6. **Test.** Plug in. The LED is off (the node starts in AUTO). It lights when the node is put in
   MANUAL (stage 4, or the website's manual switch). Quick check without BLE: temporarily move
   the LED's long leg to `VCC`: it should light; move it back.

### Stage 3a (optional but recommended first): LED instead of the fan

7. Unplug. Red LED long leg → pad **`006`**; short leg → **330 Ω** → `GND`.
8. **Test.** Plug in. Breathe on the DHT11 for a few seconds (humidity jumps past 60 %):
   the Serial Monitor prints `fan ON`, the JSON shows `"fan":1` and the red LED lights. When the
   humidity falls to 55 % or less (and the temperature is 25 °C or less) it prints `fan OFF`.
   (In a room warmer than 25 °C the fan stays on: raise the limit with
   `{"cmd":"settings","tempMax":30}` to see it switch off.)
   This LED can stay in place as an indicator when the motor is added.

### Stage 3b: the motor

**PN2222 pinout:** hold it with the **flat face toward you and the legs pointing down**. Left to
right the legs are **E (emitter), B (base), C (collector)**. Push it into three different rows.

9. Unplug USB. Fit the Power Supply Module on the end of the breadboard, both jumpers on **5V**,
   switch **off**, not yet powered.
10. One wire from the module's **GND (−, blue) rail** to a board **`GND`** pad.
11. Transistor:
    - **E** → GND rail
    - **B** → **1 kΩ** → pad **`006`**
    - **B** → **10 kΩ** → GND rail (keeps the motor off while the board boots)
    - **C** → one motor wire
12. The other motor wire → **5 V (+, red) rail**.
13. **1N4007 across the motor**, in parallel with it: the end with the **silver stripe to the
    5 V rail**, the other end to the row with the transistor's **C**. (It absorbs the voltage
    spike when the motor switches off. Fitted backwards it shorts the 5 V rail the moment the
    transistor turns on.)
14. Check before power: no wire from 5 V to `VCC` or to any board pad; grounds joined; diode
    stripe toward 5 V; the only wire from this circuit to a board pin is the 1 kΩ to `006`.
15. **Test.** Plug in USB, then power the module and switch it on. The motor must stay still.
    Breathe on the DHT11: `fan ON`, the motor spins, `"fan":1`. It stops again on `fan OFF`.
    - Motor never spins but the stage-3a LED lights: check E/B/C order and the diode direction.
    - Motor twitches but won't start: give the blade a nudge; if it then runs, use a fresh 9 V
      supply for the module.
    - Board resets when the motor starts: the grounds or the diode are wrong, or 5 V is sagging.

### Stage 4: commands

16. See "Testing the commands" at the end.

---

## Room 2 (PLANT-02): thermistor + vent servo

### Parts

- nRF52840 Pro Micro board on a breadboard, USB cable
- Thermistor (the kit's small black bead on two legs, 10 kΩ NTC) + 1 × 10 kΩ resistor
- 1 LED (any colour) + 1 × 220 Ω resistor: status LED
- Servo Motor SG90 with one of its horns (arms); card or a craft stick as the flap
- Power Supply Module + its 9 V adapter (or a USB power bank feeding a 5 V rail)
- Jumper wires (3 male-to-male to plug into the servo connector)

### Stage 1: sensor

1. Everything unplugged. Board on the breadboard.
2. Thermistor divider, built in the middle of the breadboard (not on the red rails):
   - board **`VCC`** → **10 kΩ** → row **X**
   - thermistor: one leg in row **X**, the other leg → board **`GND`** (it has no polarity)
   - row **X** → board pad **`002`**
3. In `config.h` set `#define ROOM 2`. Upload.
4. **Test.** Serial Monitor (115200). Once:
   ```
   PLANT-02 started, advertising over BLE
   sensor: NTC thermistor (temp only)
   output: vent servo
   ```
   then every 5 seconds a line like
   ```
   {"id":"PLANT-02","temp":22.8,"mode":"auto","fan":0,"out":"vent","tempMax":26}
   ```
   `temp` should be close to room temperature and rise when you pinch the bead between two
   fingers. There is no `hum` in this room. Fault messages:
   - `thermistor fault: 3.3x V ... unplugged` → the thermistor or its GND leg isn't connected
   - `thermistor fault: 0.0x V ... shorted` → row X touches GND, or the 10 kΩ / `VCC` wire is
     missing (measure `VCC` to `GND`: 3.3 V expected; if 0 V set `VCC_ON_LEVEL` to `LOW`)
   - temperature **falls** when warmed → resistor and thermistor are swapped
   - steady but a few degrees off a thermometer → put the difference in `THERM_OFFSET_C`

### Stage 2: status LED

5. Unplug. LED long leg → pad **`011`**; LED short leg → **220 Ω** → `GND`.
6. **Test.** Off in AUTO, lit in MANUAL (stage 4). Quick check: touch the long leg to `VCC`.

### Stage 3: the servo

SG90 wire colours: **brown = GND, red = +5 V, orange = signal**.

7. Unplug USB. Fit the Power Supply Module, both jumpers on **5V**, switched **off**.
8. One wire from the module's **GND (−) rail** to a board **`GND`** pad.
9. Servo **brown** → GND rail. Servo **red** → **5 V (+) rail**. Servo **orange** → pad **`006`**.
   (The signal is 3.3 V; the SG90 accepts that. Nothing from the 5 V rail goes to the board.)
10. Don't attach the flap yet; push the horn on loosely so you can see it turn.
11. **Test.** Plug in USB, switch the module on. The servo moves once to the closed position
    (0°) and goes quiet. Pinch the thermistor until `temp` reaches 26: the Serial Monitor prints
    `vent OPEN`, the horn turns 90° and the JSON shows `"fan":1`. Let go: at 25 °C or below it
    prints `vent CLOSED` and turns back. (Room already above 26 °C? Send
    `{"cmd":"settings","tempMax":30}` first.)
12. With the vent closed, fit the horn and flap so that position is "shut". Adjust
    `VENT_CLOSED_ANGLE` / `VENT_OPEN_ANGLE` in `config.h` if your flap needs other angles or
    turns the wrong way.

Notes on the servo:
- It is normal that it goes limp after each move: the sketch stops the signal 0.7 s after
  moving so the servo doesn't buzz or waste power. A light flap stays where it is.
- **Powering it without the power module:** a USB power bank's 5 V on its own rail is fine
  (GND joined to the board). Use a pad on the board only if it is labelled `VBUS`/`5V` **and** you
  measured about 5 V on it; the pad labelled `RAW`/`B+` on a nice!nano is the battery line, not
  USB 5 V, so don't run the servo from it.
- If the board resets when the servo moves, put the kit's 100 µF capacitor across the 5 V and
  GND rails (longer leg to 5 V).

### Stage 4: commands

13. See below.

---

## Testing the commands (nRF Connect on a phone, or the website)

Connect to `PLANT-01` / `PLANT-02`, enable notifications on the telemetry characteristic
(`0c360fcc-…`), and write text to the command characteristic (`3116ec59-…`):

| Write | Room 1 | Room 2 |
|---|---|---|
| `{"cmd":"fan","on":true}` | motor on, status LED on, `"mode":"manual","fan":1` | vent opens, status LED on, `"mode":"manual","fan":1` |
| `{"cmd":"fan","on":false}` | motor off, still manual | vent closes, still manual |
| `{"cmd":"mode","mode":"auto"}` | status LED off, sensor rule applied at once | same |
| `{"cmd":"settings","tempMax":24,"humMax":55}` | both thresholds change | only `tempMax` changes (`humMax` skipped) |

Each accepted command is answered by a new telemetry line straight away, and the Serial Monitor
prints `command received: ...`. A bad command prints `command ignored: ...` and changes nothing.

Disconnect nRF Connect afterwards: a node accepts one connection, and the gateway needs it.
