# Interfaces

Agreed formats between the nodes, the gateway, AWS and the website.
Change this file only when the whole team agrees.

> **Change of application (Dec 13, 2026, directed by Rafael):** the project is now
> **two-room smart ventilation**. **Evan and Peter should be told.** The node IDs
> `PLANT-01` / `PLANT-02`, the BLE UUIDs and the MQTT topics predate this change and stay as they
> are, so the gateway and AWS need no change. The soil/pump/water formats below are kept only as history.
>
> **Hardware per room (Dec 14, 2026, final):** both rooms are the SAME circuit and run the same
> sketch (`#define ROOM` in `station/config.h` only sets the ID):
> - Room 1 `PLANT-01` and Room 2 `PLANT-02`: DHT11 (temperature + humidity); output = an LED on
>   pad 006 that stands in for the fan (on = the fan would be running); status LED on pad 011
>   (lit in MANUAL). Both send `"out":"fan"`, `hum` and `humMax`.
> - An earlier Dec 14 plan (motor fan in room 1, thermistor + servo vent in room 2) was not built.
>   The firmware still supports a temperature-only sensor and a vent output as OPTIONS for room 2
>   (`ROOM2_SENSOR`, `ROOM2_OUTPUT`); the "optional" notes below say how such a node differs.

## BLE (node ↔ gateway)
Names:     PLANT-01 (room 1), PLANT-02 (room 2)
Service:   b04ee475-168d-455e-b815-bfc12dccbb47
Telemetry: 0c360fcc-a1fa-4951-808f-1bc7d79a6503   notify + read
Command:   3116ec59-c25b-470f-b257-720b4eb163c2   write
MTU:       247 (the JSON is about 80–100 bytes)

## Telemetry JSON (BLE notify, then MQTT): current, ventilation node
Room 1: {"id":"PLANT-01","temp":23,"hum":41,"mode":"auto","fan":0,"out":"fan","tempMax":26,"humMax":60}
Room 2: {"id":"PLANT-02","temp":24,"hum":38,"mode":"auto","fan":0,"out":"fan","tempMax":26,"humMax":60}
  id       PLANT-01 | PLANT-02
  temp     °C (a DHT11 gives whole degrees); null after a failed or missing read
  hum      % relative humidity; null together with temp
  mode     "auto" | "manual"
  fan      1 = output on (fan LED lit), 0 = off
  out      what this node's output is. "fan" for both built rooms
  tempMax  °C (0–50), default 26
  humMax   % (0–100), default 60
Optional (not built): a node compiled with the temperature-only sensor sends no hum and no humMax key
at all (not null, not 0), and a node compiled with the vent output sends "out":"vent", where fan 1/0
means vent open/closed. So a reader must treat a missing hum/humMax as "this room has no humidity",
and a missing out as "fan" (readings stored before Dec 14 have no out).
A node sends a reading every 5 s (each new sample) AND right away after any change (output, mode,
settings), so the website can confirm a command from the state the node reports.

AUTO rule, both rooms: fan ON when temp >= tempMax OR hum >= humMax; OFF when temp <= tempMax − 1 °C
AND hum <= humMax − 5 %; between the two bands the fan keeps its state.
(Optional temperature-only node: the same rule without the humidity terms.)
A bad or missing reading in auto turns the output off (and temp and hum are null).
MANUAL: the output stays as the last command set it; readings are still reported.

The gateway forwards any JSON unchanged, and the IoT rule stores every field, so new fields need no AWS change.

### Earlier formats (history, before the ventilation change)
Irrigation design: {"id":"PLANT-01","soil":41,"water":72,"mode":"auto","pump":0,"soilMin":35,"doseSec":5}
Milestone soil:    {"id":"PLANT-01","soil":41,"mode":"auto","pump":0,"led":1,"soilMin":35}
Milestone temperature station (nice!nano v2 + DHT; the TA confirmed on Nov 20 that it counts):
  {"id":"PLANT-01","temp":23.4,"hum":41.0,"mode":"auto","pump":0,"led":0,"tempMax":28.0}

## Command JSON (MQTT, then BLE write): current
{"cmd":"mode","mode":"auto"}        {"cmd":"mode","mode":"manual"}
{"cmd":"fan","on":true}             {"cmd":"fan","on":false}
{"cmd":"settings","tempMax":26,"humMax":60}    (either or both)

The commands are the same for both rooms. "fan" drives whatever the node's output is: the fan LED in
the built rooms (an optional vent node would open / close its vent on the same command).

Rules the node firmware follows:
- A fan command switches the node to MANUAL and sets the output; there is no timer, it stays until
  the next command.
- {"cmd":"mode","mode":"manual"} keeps the output as it is; {"cmd":"mode","mode":"auto"} applies the
  rule again immediately.
- settings: tempMax 0–50 (°C), humMax 0–100 (%); in AUTO the new thresholds apply at once.
  Thresholds live on the node (defaults from station/config.h, lost on reset).
  (Optional temperature-only node: it skips humMax, which is not checked, stored or reported;
  tempMax in the same command still applies, and a settings command with only humMax changes
  nothing there but is still answered with a reading.)
- A command with a missing or out-of-range field, or an unknown cmd, is ignored as a whole (the
  reason is printed on the node's Serial Monitor). Every accepted command is answered with an
  immediate reading.

Earlier commands (history): {"cmd":"pump","on":true,"sec":5}, {"cmd":"pump","on":false},
{"cmd":"settings","soilMin":35,"doseSec":5}. The current node firmware ignores them.

## MQTT topics (unchanged)
irrigation/{id}/telemetry    gateway → AWS IoT Core
irrigation/{id}/command      AWS → gateway
