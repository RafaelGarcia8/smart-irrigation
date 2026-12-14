# Pitch video script (5 minutes or less)

Audience: investors. Goal: the application and its value, not the code.
The narration is roughly 4 to 4½ minutes at a calm pace (TODO: time it once after the final edits). Keep it under 5:00.

## Before recording

- [ ] Both room nodes running, in auto; the dashboard open on a phone and a laptop.
- [ ] A short clip of Room 1's motor fan starting by itself when its DHT11 is warmed or breathed on, with the card showing it and Room 2 unchanged.
- [ ] A short clip of Room 2's vent flap opening when its thermistor is warmed between two fingers, with the card showing it.
- [ ] A clip of switching a room to manual on the phone, turning Room 1's fan off (or opening Room 2's vent), and the card confirming it.
- [ ] A clip of the assistant answering "Is the vent in Room 2 open, and why?".
- [ ] Nothing secret on screen. The numbers marked TODO below are placeholders: replace each with a sourced figure or remove the sentence.

## Script

### 1. Problem

**On screen:** a stuffy room, a fogged bathroom mirror, or mould in a window corner.

> Most rooms are ventilated by guesswork. A bedroom gets stuffy overnight, a bathroom stays damp long after a shower, a home office overheats in the afternoon, and nobody notices until it's uncomfortable. Humidity that stays high leads to condensation and mould, which damages walls and is bad for the people breathing it. And the usual fixes waste energy: a fan left running all day, or an air conditioner cooling a whole house when only one room is warm.

### 2. Solution

**On screen:** the two room nodes, then the dashboard on a phone.

> Two-Room Smart Ventilation puts a small node in each room. It measures the room every five seconds, and when the room gets too warm or too humid, it ventilates that room by itself. When the room is comfortable again, it stops. It waits for a clear margin before switching off, so it doesn't flick on and off all day.
>
> Rooms aren't all the same, so the nodes don't have to be. Our first room measures temperature and humidity and runs a fan. Our second room measures temperature and opens a vent. Each room has its own thresholds, because a bathroom and a bedroom don't need the same thing. All the nodes talk to one small gateway, which sends their readings securely to the cloud. From your phone you see every room separately: what it measures, and whether its fan is running or its vent is open.

### 3. Demo moment

**On screen:** the clips: Room 1's fan starting by itself, Room 2's vent opening, then the manual override on the phone with the card confirming it, then the assistant.

> Here, Room 1 warms up and its fan turns on by itself, while Room 2 stays as it is. Now Room 2 warms up, and its vent opens. If you want control, you have it: switch a room to manual and turn its fan on or off, or open and close its vent, from anywhere. The app only shows the change once the room's node confirms it, so what you see is what's really happening.
>
> You can also just ask. "Is the vent in Room 2 open, and why?" Our assistant looks at that room's real readings and explains. If the data can't answer a question, it says so instead of guessing.

### 4. Market and value

**On screen:** a simple slide: who it's for, and three benefits: comfort, healthier air, lower energy use.

> Our first customers are homeowners and renters with rooms that get damp or stuffy, and small offices, classrooms and rental properties where nobody owns the thermostat. TODO: market size figure with a source, or remove this sentence.
>
> The value comes in three parts. Comfort: each room is kept within the range you set, automatically. Healthier rooms: in a room with a humidity sensor, humidity is brought down before condensation and mould set in. TODO: a sourced figure on indoor humidity and mould, or remove. And energy: a fan runs or a vent opens only in the room that needs it and only for as long as needed, instead of all day or house-wide. TODO: estimated energy saving with a source, or remove. The hardware is built from inexpensive, widely available parts, TODO: estimated cost per room, and the cloud side scales without servers to run, because it's built on AWS's managed services.

### 5. Team

**On screen:** the three of you, or names with roles.

> We're three engineering students at the University of Arizona. Rafael built the firmware, the cloud backend and the website. Evan runs our AWS infrastructure. Peter built and debugged the hardware. TODO: adjust roles to match the agreed contribution table.

### 6. Ask

**On screen:** the dashboard with both rooms, and the website address.

> We have a working system today: two rooms, the gateway, the cloud and the app, running end to end. TODO: say this sentence only once the two rooms have been tested end to end. TODO: the ask, for example "We're looking for TODO to build a pilot of TODO rooms in a local office and student housing, design an enclosure that mounts next to an existing fan, and test it for a full season." Two-Room Smart Ventilation: fresh, comfortable rooms, ventilated only when it's needed. Thank you.

## After recording

- [ ] 5:00 or less, no secrets on screen.
- [ ] Upload to YouTube as **Unlisted**, check it plays in a private window, and put the link in the README and the report (TODO: pitch video link).
