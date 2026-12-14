// models/device.js: one document per plant station, owned by one user
const db = require("../db");

const Device = db.model("Device", {
  deviceId: { type: String, required: true, unique: true },  // "PLANT-01"
  name: String,                                              // e.g. "Basil"
  owner: { type: String, required: true },                   // username of the owner
  soilMin: { type: Number, default: 35, min: 0, max: 100 },  // water when soil % drops below this
  doseSec: { type: Number, default: 5, min: 1, max: 15 },    // seconds of pumping per dose
  tempMax: { type: Number, default: 28, min: 0, max: 60 },   // temperature station: output on above this °C
});

module.exports = Device;
