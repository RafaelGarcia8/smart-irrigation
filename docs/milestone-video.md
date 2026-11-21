# Milestone video script (5:00 or less)

The video has to show, for one plant station:

1. the station reading its sensor every few seconds and switching an LED by a rule,
2. the readings going over BLE to the ESP32-S3 gateway,
3. the gateway publishing them to AWS IoT Core,
4. the readings stored in DynamoDB,
5. creating an account, logging in, registering the station, and seeing its reading in the web app.

The narration below is about 520 words, which takes 4 to 4½ minutes at a normal pace. Read it a little slower than feels natural.

## Before recording (15 minutes)

- [ ] **Free up PLANT-01.** Each station can belong to only one account, and PLANT-01 is already registered to `demo`. In MongoDB Atlas, go to **Browse Collections → irrigation → devices** and delete the PLANT-01 document, so you can register it on camera.
- [ ] Station powered: Peter's nice!nano v2 with the DHT temperature/humidity sensor. Let it sit at room temperature so it reads below `TEMP_MAX` (28 °C unless Peter changed it; use his value in the narration) and the LED starts **off**. Check that its Serial Monitor shows real readings, not failed reads.
- [ ] Practice warming the sensor once: cup it in your fingers or breathe on it until the temperature passes `TEMP_MAX` and the LED turns on. Note how long it takes. DHT sensors are slow and read every 5 s, so rising can take 10–30 s and cooling back down longer. Blowing across it or waving it helps it cool.
- [ ] Gateway plugged into the Mac, `FAKE_READINGS` set to `0`, Serial Monitor open at 115200 baud and showing `stations=1 PLANT-01`.
- [ ] Phone hotspot on, with Maximize Compatibility.
- [ ] The two AWS tabs are in Evan's account, which only he can open, in region **us-east-2** (Ohio): check the region menu at the top right, or the table and messages won't show. Record the 1:40–3:00 segments on his laptop while the gateway runs (or have him share his screen), and join the clips.
- [ ] Browser tabs, in this order:
  1. AWS IoT Core → **MQTT test client**, already subscribed to `irrigation/#`
  2. DynamoDB → Tables → **Readings → Explore table items**
  3. The website (deployed URL, or `http://localhost:3000` with `npm run dev` running), logged out
- [ ] Close notifications (Focus → Do Not Disturb). Make browser and Serial Monitor text large (Cmd +).
- [ ] Hide anything secret: the `.env` file, `secrets.h`, the AWS access key, the MongoDB connection string.

**How to record:** QuickTime → **File → New Screen Recording** (or Cmd+Shift+5) for the screen. For the hardware, either open QuickTime → **File → New Movie Recording** with your iPhone as the camera (Continuity Camera) in a window on the screen, so everything is one take, or film the hardware with the phone separately and join the clips in iMovie.

## Script

### 0:00–0:20 · Intro

**Screen:** the README on GitHub, or the three of you on camera.

> Hi, we're Rafael, Evan and Peter, and this is our ECE 413 milestone: a smart irrigation system. Each plant gets a station that watches its conditions, and you can check on your plants from a website. For this milestone, our station measures temperature and humidity. Today we'll follow one reading from the sensor all the way to the web page.

### 0:20–1:00 · The station: sensor and LED

**Screen:** the station on the breadboard, then a hand warming the sensor until the LED turns on, and the LED turning off again as it cools. The station's Serial Monitor if it's plugged in.

> This is the plant station, a nice!nano v2, which has an nRF52840 chip, with a DHT temperature and humidity sensor. Every five seconds it reads the temperature and humidity.
>
> The rule is simple: when it's hotter than 28 degrees Celsius, the LED turns on to say it's too hot for the plant. Right now it's at room temperature, so the LED is off. *(Warm the sensor with your fingers or breath.)* As I warm it, the temperature climbs past 28, and the LED turns on. *(Let go.)* As it cools back down, the LED turns off again.

### 1:00–1:40 · BLE to the gateway

**Screen:** the gateway's Serial Monitor.

> The station sends each reading over Bluetooth Low Energy, as a small JSON message. Our gateway is an ESP32-S3. It scans for stations advertising our BLE service, connects, and subscribes to their readings.
>
> Here in its Serial Monitor you can see it's connected to PLANT-01, and every five seconds a reading arrives and gets published. The status line shows Wi-Fi, MQTT and the connected stations.

### 1:40–2:20 · AWS IoT Core

**Screen:** the MQTT test client, subscribed to `irrigation/#`.

> The gateway connects to AWS IoT Core over MQTT with TLS, using its own certificate. It publishes each reading to the topic irrigation, slash, the station ID, slash, telemetry.
>
> This is the MQTT test client in the AWS console. The messages from PLANT-01 are arriving here live, with the same temperature we saw on the gateway.

### 2:20–3:00 · DynamoDB

**Screen:** Readings → Explore table items. Refresh once on camera.

> An IoT rule takes every message on those topics, adds the station ID and a timestamp, and writes it into a DynamoDB table called Readings. The partition key is the station ID and the sort key is the time, so getting a station's newest reading is one quick query.
>
> *(Refresh.)* Each refresh shows new rows, one every five seconds.

### 3:00–4:30 · The web app

**Screen:** the website. Register, log in, add the station, wait on the dashboard, then warm the sensor.

> The web app is an Express server with a REST API. Accounts and stations are stored in MongoDB with Mongoose, and readings come from DynamoDB.
>
> First I'll create an account. *(Register.)* The form checks the username and password before sending them, and the server stores only a bcrypt hash of the password. *(Log in.)* Logging in returns a token, which the page sends with every request in the X-Auth header.
>
> The dashboard is empty, so I'll register our station, PLANT-01, and call it Basil. *(Add it.)* Its card shows the newest reading: the temperature, the humidity, the mode, the pump, and the LED. The page asks the API for new data every five seconds.
>
> *(Warm the sensor.)* Now I'll warm the sensor up… and within a few seconds the temperature on the card climbs past 28, and the card shows the LED is on because it's too hot.

### 4:30–5:00 · What's next

**Screen:** the dashboard, or the architecture diagram.

> That's one station, end to end. For the final version we're adding a soil moisture sensor, a pump with a MOSFET, a water level sensor, a second station, controls on the dashboard to water a plant or change its settings, and an AI assistant you can ask about your plants. Thanks for watching.

## If the gateway's BLE isn't working by recording time

Record what works and say so plainly:

- **Station:** show nRF Connect on your phone connected to PLANT-01, with notifications on, receiving the JSON every 5 seconds (iPhone screen recording from Control Center).
- **Gateway → AWS → website:** set `FAKE_READINGS` to `1` in `gateway/config.h`, upload, and show the gateway publishing a test PLANT-01 reading through IoT Core, DynamoDB and the dashboard. The test reading still uses the old soil format, so the card shows "Soil 42 %" rather than a temperature; say it's the gateway's built-in test reading.
- Say: "The station's BLE works on its own, and the gateway's AWS connection works on its own. Connecting the two is what we're finishing next."

## After recording

- [ ] Watch it once: 5:00 or less, every item above visible, no secrets on screen.
- [ ] Upload to YouTube as **Unlisted**. Check that the link plays in a private browser window.
- [ ] Send the link to Evan and Peter, and put it in the README's milestone table.
- [ ] Register PLANT-01 back to the `demo` account if you want the demo login to show it.
