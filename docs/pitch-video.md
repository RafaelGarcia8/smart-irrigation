# Pitch video script (5 minutes or less, three speakers)

Audience: potential investors. Goal: the application and its value, not the code.

**Total length: 4:45** (the limit is 5:00; the 15 seconds are margin). Three parts of 1:35 each, recorded in this order.

| Speaker | Part | Time | Length | Narration | Speaking time at 140 words/min | Left for pauses and clips |
|---|---|---|---|---|---|---|
| Peter | The problem, and the product in the room | 0:00–1:35 | 1:35 | 194 words | 1:23 | 0:12 |
| Evan | How it connects, keeps working and scales | 1:35–3:10 | 1:35 | 179 words | 1:17 | 0:18 |
| Rafael | What the customer sees, the assistant, the value and the ask | 3:10–4:45 | 1:35 | 218 words, including the 25-word ask | about 1:33 | about 0:02 |
| **Total** | | | **4:45** | **566 words** (about 586 with the ask) | 4:03 (4:11 with the ask) | 0:42 (0:34 with the ask) |

Text in `[TODO: …]` inside the narration is not read aloud and is not counted: replace each one with a sourced sentence or delete it. Every sourced sentence you add costs about 5 seconds; if the part goes over 1:35, cut another sentence. Rafael's part has only about 2 seconds left now that the ask is in, so any sourced sentence added there must replace another one.

**Status (Dec 15):** both rooms (the same circuit: a DHT11, an LED that stands in for the fan, and a status LED), the gateway, AWS and the live site were tested together on Dec 15 (`docs/log.md`): each room's fan LED turned on by itself when its sensor was breathed on, commands and new limits from the site reached only the room they named, and the assistant answered from both rooms' readings. So "it works today" in Part 3 is true. Not tested: how the gateway recovers when the internet comes back (only the loss was observed: the gateway reported Wi-Fi down and kept both rooms connected). No clip has been recorded yet. **Correct after recording:** if a clip shows something different from the narration, change the narration.

## Before recording

- [ ] The phone hotspot on (2.4 GHz, Maximize Compatibility) so the gateway connects; open the site once and reload it if a page looks broken.
- [ ] Both room nodes running in auto; the dashboard open on a phone and on a laptop, logged in as the demo account (its rooms are named Room 1 and Room 2).
- [ ] Clip A (Peter): both nodes in frame; Room 1's fan LED turning on by itself when its DHT11 is breathed on, Room 2's LED staying off. In the Dec 15 test it was the humidity that turned it on (97 %), which is what the narration says.
- [ ] Clip B (Peter): both nodes in frame; Room 2's fan LED turning on after its humidity limit is lowered from the phone to below the room's current humidity, Room 1 unchanged. Tested on Dec 15 on Room 1 only (limit 11: fan on within a second); try it on Room 2 before recording.
- [ ] Clip C (Rafael): on the phone, a room switched to manual and its fan turned on, with the card waiting and then confirming.
- [ ] Clip D (Rafael): the assistant answering "Is the fan in Room 2 on, and why?".
- [x] Photos for the slides: one room node, both nodes side by side, the gateway (in the pitch deck).
- [ ] The slides below, one deck, in speaker order.
- [ ] Nothing secret on screen (no `.env`, `secrets.h`, certificates, tokens, Wi-Fi password).

## Part 1: Peter, the problem and the product in the room (0:00–1:35)

| Time | On screen (shot or slide) | Says |
|---|---|---|
| 0:00–0:30 | Slide 1 (title), then Slide 2 (the problem) | Most rooms are ventilated by guesswork. A bedroom gets stuffy overnight, a bathroom stays damp long after a shower, a home office overheats in the afternoon, and nobody notices until it's uncomfortable. Humidity that stays high leads to condensation and mould. And the usual fixes waste energy: a fan left running all day, or air conditioning for a whole house when only one room is warm. `[TODO: one sourced figure on damp or mould in homes, or delete]` |
| 0:30–1:00 | Slide 3 (the product), with the photo of a room node | Two-Room Smart Ventilation puts a small node in each room. It measures the room every five seconds, and when the room gets too warm or too humid, it ventilates that room by itself. When the room is comfortable again, it stops. It waits for a clear margin before it switches off, so it doesn't flick on and off all day. |
| 1:00–1:35 | Clip A (Room 1's fan LED turns on), then Clip B (Room 2's turns on at its own limit), then Slide 4 | This is our prototype. Each node measures temperature and humidity, and a light stands in for the room's fan. Here the air in the first room gets humid, and its fan switches on by itself. The second room is still comfortable, so its fan stays off. Each room has its own limits, because a bathroom and a bedroom need different things. Evan will explain how the rooms connect. |

### Slides (Peter)

- **Slide 1: Two-Room Smart Ventilation**
  - Fresh, comfortable rooms, ventilated only when needed
  - Peter, Evan, Rafael · University of Arizona
- **Slide 2: Rooms are ventilated by guesswork**
  - Visual: three pictures side by side: a stuffy bedroom, a fogged bathroom mirror, mould in a window corner (TODO: use photos you took or images you are licensed to use, with credit)
  - Fans left on all day, or cooling the whole house for one room
- **Slide 3: A node in every room**
  - Visual: photo of the Room 1 node (in the deck)
  - Measures every 5 seconds
  - Starts and stops ventilation by itself
- **Slide 4: Two rooms, each with its own limits**
  - Visual: photo of the two nodes side by side (in the deck)
  - Each room: temperature + humidity → fan (a light in the prototype)
  - Each room decides for itself

## Part 2: Evan, how it connects, keeps working and scales (1:35–3:10)

| Time | On screen (shot or slide) | Says |
|---|---|---|
| 1:35–2:05 | Slide 5 (architecture diagram) | Every node talks to one small gateway in the home, over Bluetooth Low Energy. That keeps the nodes simple: they need no Wi-Fi and no password of their own. The gateway sends each room's readings to the cloud over an encrypted connection, and it proves who it is with its own certificate. Every reading is stored with the room it came from. |
| 2:05–2:40 | Slide 6 (reliability) | It is built to keep working when things go wrong. The decision to ventilate is made in the room, so if the internet goes down, each room still looks after itself. When the connection comes back, the gateway reconnects on its own, and the readings continue. And every command is addressed to one room, so switching the bedroom fan never touches the bathroom. |
| 2:40–3:10 | Slide 7 (scaling) | The cloud side runs on managed AWS services, so there are no servers for us to maintain, and more homes don't mean more machines to look after. Today one gateway serves two rooms; more rooms per gateway is our next step. The hardware uses widely available parts. `[TODO: estimated parts cost per room with the price list it comes from, or delete]` Rafael will show what the customer sees. |

### Slides (Evan)

- **Slide 5: From the room to the cloud**
  - Visual: architecture diagram: two room nodes → BLE → gateway → encrypted MQTT → AWS IoT Core → database → website and phone
- **Slide 6: Built to keep working**
  - Each room decides locally: no internet needed to ventilate
  - The gateway reconnects by itself
  - A command reaches one room only
- **Slide 7: Ready to grow**
  - Managed AWS services: no servers to run
  - Today: 1 gateway, 2 rooms. Next: more rooms per gateway
  - Parts cost per room: TODO (sourced figure, or remove this bullet)

## Part 3: Rafael, the customer's view, the value and the ask (3:10–4:45)

| Time | On screen (shot or slide) | Says |
|---|---|---|
| 3:10–3:38 | Clip C (phone: manual, fan on, the card waits and then confirms) | From your phone you see every room separately: what it measures, and whether its fan is running. If you want control, you have it. Switch a room to manual and control its fan from anywhere. The app shows the change only after the room's node confirms it, so what you see is what is really happening. |
| 3:38–3:54 | Clip D (the assistant answering), over Slide 8 | You can also just ask. "Is the fan in Room 2 on, and why?" Our assistant looks at that room's real readings and explains. If the data can't answer a question, it says so instead of guessing. |
| 3:54–4:18 | Slide 9 (customers and value) | Our first customers are people with rooms that get damp or stuffy, and small offices, classrooms and rentals where nobody owns the thermostat. `[TODO: market size with a source, or delete]` The value comes in three parts. Comfort, room by room. Healthier air, where humidity is kept down. `[TODO: sourced figure on humidity and mould, or delete]` And lower energy use, because a fan runs only where and when it is needed. `[TODO: estimated energy saving with a source, or delete]` |
| 4:18–4:45 | Slide 10 (team and ask), ending on the dashboard with both rooms | We are three engineering students at the University of Arizona: Peter on hardware, Evan on cloud infrastructure, and me on the app. And it works today, end to end, in two rooms. We're asking for a one-semester pilot in ten rooms of one building. It pays for the nodes, and shows how much less the fans run. Two-Room Smart Ventilation: fresh, comfortable rooms, ventilated only when it's needed. Thank you. |

### Slides (Rafael)

- **Slide 8: See it, control it, ask about it**
  - Visual: screenshot of the dashboard with both room cards (in the deck)
  - Shows only what the room confirms
  - An assistant that answers from real readings
- **Slide 9: Who it's for, and why**
  - Homes with damp or stuffy rooms; small offices, classrooms, rentals
  - Comfort · healthier air · lower energy use
  - Market size: TODO (sourced figure, or remove this bullet)
- **Slide 10: Team and ask**
  - Peter: hardware · Evan: cloud infrastructure · Rafael: app and testing
  - The ask: a one-semester pilot, ten rooms in one building. It pays for the nodes, and measures comfort and fan run-time against today.
  - Visual: the website address and the dashboard with both rooms

## TODOs for the team

- [ ] **Peter:** a sourced figure on damp or mould in homes for the first shot (0:00–0:30), or delete the placeholder.
- [x] **Peter:** photos of one node on its own and of the two nodes side by side (in the deck).
- [ ] **Peter:** pictures for Slide 2 that you took yourselves or are licensed to use.
- [ ] **Peter:** record Clip A and Clip B (both nodes report real readings since Dec 15). Check that each clip matches the narration: in the test, Clip A's fan light came on from humidity, as the narration says. Clip B has been tried on Room 1 only.
- [ ] **Evan:** "the gateway reconnects on its own" (2:05–2:40) is what the code does, but only the loss of Wi-Fi has been observed. Turn the hotspot off and on once and confirm it before recording.
- [ ] **Evan:** the architecture diagram for Slide 5 (the report also needs it as `docs/img/architecture.png`).
- [ ] **Evan:** estimated parts cost per room with its price source, or delete the sentence and the bullet on Slide 7.
- [ ] **Rafael:** record Clip C and Clip D.
- [x] **Rafael:** dashboard screenshot for Slide 8 (in the deck).
- [ ] **Rafael:** market size, humidity and mould figure, and energy saving: each with a source, or delete it. Do not invent numbers.
- [x] **Rafael:** the ask is written (25 words, a one-semester pilot in ten rooms). "It works today" is now in the narration: both rooms were tested end to end on Dec 15.
- [ ] **All:** the roles on Slide 10 and in the narration (Peter hardware, Evan cloud infrastructure, Rafael app and testing) must agree with the Team section of the home page (`cloud/public/index.html`), the README and the contribution table in `docs/report.md`.
- [ ] **All:** rehearse once with a timer. Each part 1:35 or less, total 4:45 or less, never over 5:00. Correct any sentence that the clips contradict.
- [ ] **All:** upload to YouTube as **Unlisted**, check that it plays in a private window, and put the link in the README and the report (both still say TODO for the pitch video link).
