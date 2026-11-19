# Smart Irrigation (ECE 413 · Make It Smart)

Two plant stations measure soil moisture and water left, and water the plant when the soil is dry.
An ESP32-S3 gateway relays readings over BLE → MQTT to AWS, and a web dashboard shows them.

## Team
- Rafael: firmware, cloud, web app
- Evan: AWS account
- Peter: hardware

## Folders
- `station/`: nRF52840 plant station firmware (Arduino)
- `gateway/`: ESP32-S3 gateway firmware (Arduino)
- `cloud/`: Express app (API + web pages in `public/`), runs locally and on AWS Lambda
- `docs/`: interfaces, API docs, build log

## Milestone status
_To fill in Friday: what works, how to run each part, and the video link._
