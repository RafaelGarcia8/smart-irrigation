// routes/devices.js: milestone version. Phase 3 adds settings, commands and delete.
const router = require("express").Router();
const auth = require("../middleware/auth");
const Device = require("../models/device");
const Reading = require("../models/reading");

// GET /api/devices → the logged-in user's stations, each with its newest reading.
// If DynamoDB can't be reached, the station still comes back, with latest: null and a readingsError,
// so the dashboard can say exactly what's wrong instead of failing completely.
router.get("/devices", auth, async function (req, res) {
  const devices = await Device.find({ owner: req.username }).sort({ deviceId: 1 });
  const result = await Promise.all(devices.map(async function (d) {
    const station = { deviceId: d.deviceId, name: d.name, soilMin: d.soilMin, doseSec: d.doseSec, latest: null };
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

module.exports = router;
