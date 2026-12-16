// routes/devices.js: the logged-in user's room nodes (two-room smart ventilation):
// their readings, thresholds and commands. IDs stay PLANT-xx (they predate the change).
// The rooms differ in hardware (Room 1: temperature + humidity and a fan; Room 2: temperature only
// and a servo vent), but the API treats them alike: readings are returned exactly as the node sent
// them (including "out":"fan"|"vent" and "hum" only where it exists), and the website decides what
// to show from those fields. Nothing here depends on which ID a node has.
const router = require("express").Router();
const auth = require("../middleware/auth");
const Device = require("../models/device");
const Reading = require("../models/reading");
const { publishCommand } = require("../lib/iot");

const ID_PATTERN = /^PLANT-\d{2}$/;   // node IDs, same as the BLE names

// The fields a room node returns, as plain JSON (what GET and PUT return).
// Old documents may still hold soilMin/doseSec from the irrigation version; they're never returned.
function deviceFields(d) {
  return { deviceId: d.deviceId, name: d.name, tempMax: d.tempMax, humMax: d.humMax };
}

// True if value is a JSON object (not null, not an array)
function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// Names of the fields in obj that aren't in allowed
function extraFields(obj, allowed) {
  return Object.keys(obj).filter(function (k) { return !allowed.includes(k); });
}

// Finds :id for the logged-in owner. Sends 400 (bad ID) or 404 (missing or someone else's)
// and returns null, so the route just returns. Another user's node looks the same as none.
async function findOwnedDevice(req, res) {
  if (!ID_PATTERN.test(req.params.id)) {
    res.status(400).json({ error: "Station IDs look like PLANT-01" });
    return null;
  }
  const device = await Device.findOne({ deviceId: req.params.id, owner: req.username });
  if (!device) {
    res.status(404).json({ error: "Station not found" });
  }
  return device;
}

// GET /api/devices → the logged-in user's room nodes, each with its newest reading.
// If DynamoDB can't be reached, the node still comes back, with latest: null and a readingsError,
// so the dashboard can say exactly what's wrong instead of failing completely.
router.get("/devices", auth, async function (req, res) {
  const devices = await Device.find({ owner: req.username }).sort({ deviceId: 1 });
  const result = await Promise.all(devices.map(async function (d) {
    const station = deviceFields(d);
    station.latest = null;
    try {
      const [latest] = await Reading.latest(d.deviceId, 1);
      station.latest = latest || null;
    } catch (ex) {
      console.error("Readings unavailable for " + d.deviceId + ": " + ex.message);
      station.readingsError = "Readings are unavailable right now";
    }
    return station;
  }));
  res.json(result);
});

// POST /api/devices  { deviceId, name } → 201 with the new node
router.post("/devices", auth, async function (req, res) {
  const { deviceId, name } = req.body || {};
  // Both must be text: an object here could otherwise end up inside a database query
  if (typeof deviceId !== "string" || !ID_PATTERN.test(deviceId)) {
    return res.status(400).json({ error: "Station IDs look like PLANT-01" });
  }
  if (name !== undefined && (typeof name !== "string" || name.trim().length > 40)) {
    return res.status(400).json({ error: "name must be at most 40 characters" });
  }
  if (await Device.findOne({ deviceId })) {
    return res.status(400).json({ error: "That station is already registered" });
  }
  const device = await Device.create({ deviceId, name: (name || "").trim() || deviceId, owner: req.username });
  res.status(201).json(deviceFields(device));   // only the public fields, not the database document
});

// PUT /api/devices/:id  {"name":"Room 1"} → 200 with the node
// Owner only. Renames a room. Only the name can change: the device ID is fixed, because it is
// the node's BLE name and part of its MQTT topics. Nothing is sent to the node.
router.put("/devices/:id", auth, async function (req, res) {
  const device = await findOwnedDevice(req, res);
  if (!device) return;
  const body = req.body;
  if (!isObject(body) || extraFields(body, ["name"]).length) {
    return res.status(400).json({ error: "Send only a name, for example {\"name\":\"Room 1\"}" });
  }
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (name.length < 1 || name.length > 40) {
    return res.status(400).json({ error: "name must be 1 to 40 characters" });
  }
  device.name = name;
  await device.save();
  res.json(deviceFields(device));
});

// GET /api/devices/:id/readings?limit=1 → newest readings first, only for the node's owner.
// At most 720 at once: about an hour at one reading every 5 seconds, which is what the
// dashboard's History graph shows.
router.get("/devices/:id/readings", auth, async function (req, res) {
  const device = await Device.findOne({ deviceId: req.params.id, owner: req.username });
  if (!device) {
    return res.status(404).json({ error: "Station not found" });
  }
  const limit = Math.min(Math.max(parseInt(req.query.limit) || 1, 1), 720);
  res.json(await Reading.latest(device.deviceId, limit));
});

// Checks a command body against the agreed command JSON and builds a clean copy with only the
// known fields, so nothing unexpected is ever forwarded to a node. Returns { command } or { error }.
function buildCommand(body) {
  if (!isObject(body)) {
    return { error: "Send a JSON command, for example {\"cmd\":\"mode\",\"mode\":\"auto\"}" };
  }
  if (body.cmd === "mode") {
    // Switch between automatic (sensor) control and manual control; "auto" = back to auto,
    // and the node re-checks its thresholds at once
    if (extraFields(body, ["cmd", "mode"]).length) {
      return { error: "A mode command has only cmd and mode" };
    }
    if (body.mode !== "auto" && body.mode !== "manual") {
      return { error: "mode must be \"auto\" or \"manual\"" };
    }
    return { command: { cmd: "mode", mode: body.mode } };
  }
  if (body.cmd === "fan") {
    // Switch the room's output: fan on/off, or vent open/closed on a node whose output is a vent
    // (the wire command is "fan" for both, so the node firmware and gateway share one format).
    // The NODE switches itself to manual when it gets a fan command (the API sends only this
    // command), and holds that state until back-to-auto.
    if (extraFields(body, ["cmd", "on"]).length) {
      return { error: "A fan command has only cmd and on" };
    }
    if (body.on !== true && body.on !== false) {
      return { error: "on must be true or false" };
    }
    return { command: { cmd: "fan", on: body.on } };
  }
  if (body.cmd === "pump") {
    return { error: "There is no pump: the command is {\"cmd\":\"fan\",\"on\":true|false}" };
  }
  if (body.cmd === "settings") {
    return { error: "Change settings with PUT /api/devices/:id/settings" };
  }
  return { error: "cmd must be \"mode\" or \"fan\"" };
}

// POST /api/devices/:id/command  {"cmd":"fan","on":true} → 202
// Owner only. 202 Accepted: AWS IoT took the command; the dashboard confirms it by polling
// GET /api/devices until the node's own reading shows the new mode or fan state.
router.post("/devices/:id/command", auth, async function (req, res) {
  const device = await findOwnedDevice(req, res);
  if (!device) return;

  const { command, error } = buildCommand(req.body);
  if (error) {
    return res.status(400).json({ error: error });
  }

  try {
    // Publishes to irrigation/<id>/command, so only this node's BLE link receives it (lib/iot.js)
    const topic = await publishCommand(device.deviceId, command);
    res.status(202).json({ deviceId: device.deviceId, command: command, topic: topic, sentAt: Date.now() });
  } catch (ex) {
    console.error("IoT publish failed for " + device.deviceId + ": " + (ex.name || "Error") + ": " + ex.message);
    res.status(502).json({ error: "Could not reach the station's gateway (AWS IoT publish failed)" });
  }
});

// Allowed settings (the automatic thresholds) and their ranges.
// In auto mode the node switches its output on (fan on / vent open) when the temperature reaches
// tempMax or, if it has a humidity sensor, the humidity reaches humMax.
const SETTINGS = {
  tempMax: { min: 0, max: 50, error: "tempMax must be a number from 0 to 50 (°C)" },
  humMax: { min: 0, max: 100, error: "humMax must be a number from 0 to 100 (%)" },
};
const SETTING_NAMES = Object.keys(SETTINGS).join(", ");

// PUT /api/devices/:id/settings  {"tempMax":26,"humMax":60} or {"tempMax":26} → 200
// Owner only. Saves the thresholds in MongoDB first (so they're never lost), then sends
// {"cmd":"settings", ...only the fields given} to the node through AWS IoT.
//
// Either field alone is valid. That matters for a room with no humidity sensor: the dashboard
// sends only tempMax for it, and because `changes` holds just the fields the client supplied,
// the node gets {"cmd":"settings","tempMax":..} with no humMax (a temperature-only node
// skips humMax anyway and still applies tempMax; see applySettings() in station.ino). The stored humMax (schema default 60) is never published
// on its own; it stays in the record unused and the website doesn't show it for such a room.
router.put("/devices/:id/settings", auth, async function (req, res) {
  const device = await findOwnedDevice(req, res);
  if (!device) return;

  const body = req.body;
  if (!isObject(body)) {
    return res.status(400).json({ error: "Send a JSON object with tempMax and/or humMax" });
  }
  const extra = extraFields(body, Object.keys(SETTINGS));
  if (extra.length) {
    return res.status(400).json({ error: "Unknown setting: " + extra.join(", ") + ". Allowed: " + SETTING_NAMES });
  }
  const changes = {};
  for (const key of Object.keys(SETTINGS)) {
    if (body[key] === undefined) continue;
    const rule = SETTINGS[key];
    const value = body[key];
    const ok = typeof value === "number" && Number.isFinite(value) && value >= rule.min && value <= rule.max;
    if (!ok) {
      return res.status(400).json({ error: rule.error });
    }
    changes[key] = value;
  }
  if (!Object.keys(changes).length) {
    return res.status(400).json({ error: "Send at least one of " + SETTING_NAMES });
  }

  device.set(changes);
  await device.save();   // a database error goes to the JSON error handler (500)

  const result = { device: deviceFields(device), published: true };
  try {
    await publishCommand(device.deviceId, Object.assign({ cmd: "settings" }, changes));
  } catch (ex) {
    console.error("IoT publish failed for " + device.deviceId + ": " + (ex.name || "Error") + ": " + ex.message);
    result.published = false;
    result.warning = "Settings saved, but the room node couldn't be reached. Save them again when it's online.";
  }
  res.json(result);
});

module.exports = router;
