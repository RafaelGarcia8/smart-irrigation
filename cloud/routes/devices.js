// routes/devices.js: milestone version. Phase 3 adds the station list, settings, commands and delete.
const router = require("express").Router();
const auth = require("../middleware/auth");
const Device = require("../models/device");
const Reading = require("../models/reading");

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
