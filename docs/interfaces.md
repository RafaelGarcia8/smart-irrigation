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

## Command JSON (MQTT, then BLE write)
{"cmd":"mode","mode":"auto"}        {"cmd":"mode","mode":"manual"}
{"cmd":"pump","on":true,"sec":5}    {"cmd":"pump","on":false}
{"cmd":"settings","soilMin":35,"doseSec":5}

## MQTT topics
irrigation/{id}/telemetry    gateway → AWS IoT Core
irrigation/{id}/command      AWS → gateway
