# Interfaces

Agreed formats between the station, the gateway, AWS and the website.
Change this file only when the whole team agrees.

## BLE (station ↔ gateway)
Names:     PLANT-01, PLANT-02
Service:   b04ee475-168d-455e-b815-bfc12dccbb47
Telemetry: 0c360fcc-a1fa-4951-808f-1bc7d79a6503   notify + read
Command:   3116ec59-c25b-470f-b257-720b4eb163c2   write
MTU:       247 (the JSON is about 100 bytes)

## Telemetry JSON (BLE notify, then MQTT)
{"id":"PLANT-01","soil":41,"water":72,"mode":"auto","pump":0,"soilMin":35,"doseSec":5}
Milestone version: {"id":"PLANT-01","soil":41,"mode":"auto","pump":0,"led":1,"soilMin":35}   (led = the milestone output; 1 means dry)
Milestone temperature station (Peter's nice!nano v2 + DHT sensor; the TA confirmed on Nov 20 that it counts):
  {"id":"PLANT-01","temp":23.4,"hum":41.0,"mode":"auto","pump":0,"led":0,"tempMax":28.0}   (°C and %; led 1 means hotter than tempMax)
The gateway forwards any of these unchanged, and the IoT rule stores every field, so new fields need no AWS change. The dashboard shows temp/hum, soil and water when present.

### Station firmware v2 (final; station/station.ino, kind chosen in station/config.h)
A station sends a full reading every 5 s AND right away after any change (output on/off, mode,
settings, red LED), so the website can confirm a command from the state the station reports.

TEMP station (PLANT-01, DHT11):
  {"id":"PLANT-01","temp":23.4,"hum":41,"mode":"auto","pump":0,"led":0,"tempMax":28}
  temp     °C, one decimal (a DHT11 gives whole degrees); null when there was no good read in the last 15 s
  hum      % relative humidity, one decimal; null together with temp
  mode     "auto" | "manual"
  led      1 = the output (LED, plus an optional fan) is on
  pump     ALWAYS EQUAL TO led on a temperature station: it mirrors the output, so the dashboard's
           Run pump / Stop pump confirmation works on this station too
  tempMax  °C, the auto threshold (0–60). Auto: output on when temp > tempMax, off when
           temp < tempMax − 0.5 (0.5 °C hysteresis). No recent good reading in auto → output off

SOIL station (PLANT-02, soil probe + motor as the "pump"):
  {"id":"PLANT-02","soil":41,"mode":"auto","pump":0,"soilMin":35,"doseSec":5,"led":0}
  soil     0–100 % from the calibrated probe; null before the first read
  mode     "auto" | "manual"
  pump     1 = motor running (blue LED on)
  soilMin  % (0–100). Auto: Watching → Dosing (soil < soilMin: pump on for doseSec) → Soaking (pump off 2 min) → Watching
  doseSec  seconds per dose (1–15)
  led      1 = red LED "soil dry" (soil < soilMin), in both modes
  No "water" field: this station has no water-level sensor (the kit's only analog probe is used
  as the soil probe), so the design's water-low rule is not implemented.

## Command JSON (MQTT, then BLE write)
{"cmd":"mode","mode":"auto"}        {"cmd":"mode","mode":"manual"}
{"cmd":"pump","on":true,"sec":5}    {"cmd":"pump","on":false}
{"cmd":"settings","soilMin":35,"doseSec":5}
{"cmd":"settings","tempMax":28}     (temperature station, 0–60 °C)

Rules the station firmware follows (both kinds):
- A pump command switches the station to MANUAL. {"cmd":"pump","on":true,"sec":N} runs the output
  for N s (whole number 1–15; without sec: doseSec on a soil station, 5 s on a temperature station),
  then turns it off and stays in manual. {"cmd":"pump","on":false} turns it off now and stays in manual.
- {"cmd":"mode","mode":"manual"} turns the output off; nothing runs until a pump command.
- {"cmd":"mode","mode":"auto"} turns the output off and gives control back to the sensor
  (the soil station restarts from Watching).
- On a temperature station the pump command drives the LED/fan output, and "pump" in telemetry mirrors it.
- settings may carry only some fields; fields meant for the other kind of station are ignored.
- Safety: the output never runs more than 15 s per run; soilMin 0–100, doseSec 1–15, tempMax 0–60.
- A command with a missing or out-of-range field is ignored as a whole (the reason is printed on the
  station's Serial Monitor). Every accepted command is answered with an immediate reading.
- Settings live in RAM: after a reset the station starts in auto with the defaults from config.h.

## MQTT topics
irrigation/{id}/telemetry    gateway → AWS IoT Core
irrigation/{id}/command      AWS → gateway
