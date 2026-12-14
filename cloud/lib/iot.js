// lib/iot.js: sends one command to one room node through AWS IoT Core.
//
// How a command reaches exactly one room (command routing):
//   1. The API (routes/devices.js) checks the user owns the node, validates the command,
//      and calls publishCommand("PLANT-02", {"cmd":"fan","on":true}).
//   2. We publish the JSON over HTTPS to the MQTT topic named by the device ID:
//      irrigation/PLANT-02/command. The device ID is part of the topic, not the payload,
//      so the message can only be meant for that one node. (The "irrigation" topic prefix and
//      PLANT-xx IDs predate the switch to ventilation and were kept so AWS needed no changes.)
//   3. The ESP32-S3 gateway is subscribed to irrigation/+/command over MQTT/TLS. When a message
//      arrives it reads the middle part of the topic (PLANT-02).
//   4. The gateway writes the JSON to the BLE command characteristic of the connected node
//      whose BLE name matches (PLANT-02) and to no other node, so Room 1's fan never changes.
//   5. The node acts on it and immediately sends a new reading, which the dashboard polls
//      to show the state the device actually reports.
const { IoTDataPlaneClient, PublishCommand } = require("@aws-sdk/client-iot-data-plane");

let client = null;   // made on first use, so the app still loads without IOT_ENDPOINT

// IOT_ENDPOINT is the account's data endpoint, e.g. "abc123-ats.iot.us-east-2.amazonaws.com".
// Accept it with or without "https://" so either form works in .env or on Lambda.
function getClient() {
  if (!client) {
    const endpoint = (process.env.IOT_ENDPOINT || "").trim();
    if (!endpoint) {
      throw new Error("IOT_ENDPOINT is not set");
    }
    client = new IoTDataPlaneClient({
      region: process.env.AWS_REGION || "us-east-2",
      endpoint: /^https?:\/\//.test(endpoint) ? endpoint : "https://" + endpoint,
    });
  }
  return client;
}

// The topic a station's commands go to (the gateway subscribes to irrigation/+/command)
function commandTopic(deviceId) {
  return "irrigation/" + deviceId + "/command";
}

// Publishes command (a plain object) as JSON to irrigation/<deviceId>/command.
// QoS 1: AWS IoT keeps trying to deliver it to the gateway's subscription.
// Returns the topic; throws if AWS IoT can't be reached or refuses the publish.
async function publishCommand(deviceId, command) {
  const topic = commandTopic(deviceId);
  await getClient().send(new PublishCommand({
    topic: topic,
    qos: 1,
    payload: Buffer.from(JSON.stringify(command)),
  }));
  return topic;
}

module.exports = { publishCommand, commandTopic };
