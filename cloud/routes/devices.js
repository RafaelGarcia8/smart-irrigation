// routes/devices.js: the logged-in user's stations, their readings, settings and commands
const router = require("express").Router();
const auth = require("../middleware/auth");
const Device = require("../models/device");
const Reading = require("../models/reading");
const { publishCommand } = require("../lib/iot");

const ID_PATTERN = /^PLANT-\d{2}$/;   // station IDs, same as the BLE names

// The settings fields a station stores, as plain JSON (what GET and PUT return)
function deviceFields(d) {
  return { deviceId: d.deviceId, name: d.name, soilMin: d.soilMin, doseSec: d.doseSec, tempMax: d.tempMax };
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
// and returns null, so the route just returns. Another user's station looks the same as none.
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

// GET /api/devices → the logged-in user's stations, each with its newest reading.
// If DynamoDB can't be reached, the station still comes back, with latest: null and a readingsError,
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

// POST /api/devices  { deviceId, name } → 201 with the new station
router.post("/devices", auth, async function (req, res) {
  const { deviceId, name } = req.body;
  if (!/^PLANT-\d{2}$/.test(deviceId || "")) {
    return res.status(400).json({ error: "Station IDs look like PLANT-01" });
  }
  if (await Device.findOne({ deviceId })) {
    return res.status(400).json({ error: "That station is already registered" });
  }
  const device = await Device.create({ deviceId, name: name || deviceId, owner: req.username });
  res.status(201).json(device);
});

// GET /api/devices/:id/readings?limit=1 → newest readings first, only for the station's owner
router.get("/devices/:id/readings", auth, async function (req, res) {
  const device = await Device.findOne({ deviceId: req.params.id, owner: req.username });
  if (!device) {
    return res.status(404).json({ error: "Station not found" });
  }
  const limit = Math.min(parseInt(req.query.limit) || 1, 100);
  res.json(await Reading.latest(device.deviceId, limit));
});

// Checks a command body against the agreed command JSON (docs/interfaces.md) and builds a clean
// copy with only the known fields, so nothing unexpected is ever forwarded to a station.
// Returns { command } or { error }.
function buildCommand(body, device) {
  if (!isObject(body)) {
    return { error: "Send a JSON command, for example {\"cmd\":\"mode\",\"mode\":\"auto\"}" };
  }
  if (body.cmd === "mode") {
    // Switch between automatic (sensor) control and manual control; "auto" = back to auto
    if (extraFields(body, ["cmd", "mode"]).length) {
      return { error: "A mode command has only cmd and mode" };
    }
    if (body.mode !== "auto" && body.mode !== "manual") {
      return { error: "mode must be \"auto\" or \"manual\"" };
    }
    return { command: { cmd: "mode", mode: body.mode } };
  }
  if (body.cmd === "pump") {
    // Run or stop the output. The station switches itself to manual on a pump command.
    if (body.on === false) {
      if (extraFields(body, ["cmd", "on"]).length) {
        return { error: "A pump-off command has only cmd and on" };
      }
      return { command: { cmd: "pump", on: false } };
    }
    if (body.on !== true) {
      return { error: "on must be true or false" };
    }
    if (extraFields(body, ["cmd", "on", "sec"]).length) {
      return { error: "A pump-on command has only cmd, on and sec" };
    }
    // sec is optional: the station's saved doseSec is used if it's left out
    const sec = body.sec === undefined ? device.doseSec : body.sec;
    if (!Number.isInteger(sec) || sec < 1 || sec > 15) {
      return { error: "sec must be a whole number of seconds from 1 to 15" };
    }
    return { command: { cmd: "pump", on: true, sec: sec } };
  }
  if (body.cmd === "settings") {
    return { error: "Change settings with PUT /api/devices/:id/settings" };
  }
  return { error: "cmd must be \"mode\" or \"pump\"" };
}

// POST /api/devices/:id/command  {"cmd":"mode","mode":"manual"} → 202
// Owner only. 202 Accepted: AWS IoT took the command; the dashboard confirms it by polling
// GET /api/devices until the station's own reading shows the new mode or output state.
router.post("/devices/:id/command", auth, async function (req, res) {
  const device = await findOwnedDevice(req, res);
  if (!device) return;

  const { command, error } = buildCommand(req.body, device);
  if (error) {
    return res.status(400).json({ error: error });
  }

  try {
    // Publishes to irrigation/<id>/command, so only this station's gateway link receives it (lib/iot.js)
    const topic = await publishCommand(device.deviceId, command);
    res.status(202).json({ deviceId: device.deviceId, command: command, topic: topic, sentAt: Date.now() });
  } catch (ex) {
    console.error("IoT publish failed for " + device.deviceId + ": " + (ex.name || "Error") + ": " + ex.message);
    res.status(502).json({ error: "Could not reach the station's gateway (AWS IoT publish failed)" });
  }
});

// Allowed settings and their ranges. tempMax is for the temperature-station variant.
const SETTINGS = {
  soilMin: { min: 0, max: 100, integer: true, error: "soilMin must be a whole number from 0 to 100" },
  doseSec: { min: 1, max: 15, integer: true, error: "doseSec must be a whole number of seconds from 1 to 15" },
  tempMax: { min: 0, max: 60, integer: false, error: "tempMax must be a number from 0 to 60 (°C)" },
};

// PUT /api/devices/:id/settings  {"soilMin":35,"doseSec":5} → 200
// Owner only. Saves the settings in MongoDB first (so they're never lost), then sends
// {"cmd":"settings", ...only the fields given} to the station through AWS IoT.
router.put("/devices/:id/settings", auth, async function (req, res) {
  const device = await findOwnedDevice(req, res);
  if (!device) return;

  const body = req.body;
  if (!isObject(body)) {
    return res.status(400).json({ error: "Send a JSON object with soilMin, doseSec and/or tempMax" });
  }
  const extra = extraFields(body, Object.keys(SETTINGS));
  if (extra.length) {
    return res.status(400).json({ error: "Unknown setting: " + extra.join(", ") + ". Allowed: soilMin, doseSec, tempMax" });
  }
  const changes = {};
  for (const key of Object.keys(SETTINGS)) {
    if (body[key] === undefined) continue;
    const rule = SETTINGS[key];
    const value = body[key];
    const ok = typeof value === "number" && Number.isFinite(value) &&
      (!rule.integer || Number.isInteger(value)) && value >= rule.min && value <= rule.max;
    if (!ok) {
      return res.status(400).json({ error: rule.error });
    }
    changes[key] = value;
  }
  if (!Object.keys(changes).length) {
    return res.status(400).json({ error: "Send at least one of soilMin, doseSec, tempMax" });
  }

  device.set(changes);
  await device.save();   // a database error goes to the JSON error handler (500)

  const result = { device: deviceFields(device), published: true };
  try {
    await publishCommand(device.deviceId, Object.assign({ cmd: "settings" }, changes));
  } catch (ex) {
    console.error("IoT publish failed for " + device.deviceId + ": " + (ex.name || "Error") + ": " + ex.message);
    result.published = false;
    result.warning = "Settings saved, but the station couldn't be reached. Save them again when it's online.";
  }
  res.json(result);
});

module.exports = router;
