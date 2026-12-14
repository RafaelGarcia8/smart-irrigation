// models/device.js: one document per room node (two-room smart ventilation), owned by one user.
// IDs stay "PLANT-01"/"PLANT-02" (they predate the change); the name says the room, e.g. "Room 1".
// Documents saved by the irrigation version may still hold soilMin/doseSec; they're ignored.
const db = require("../db");

const Device = db.model("Device", {
  deviceId: { type: String, required: true, unique: true },  // "PLANT-01"
  name: String,                                              // e.g. "Room 1"
  owner: { type: String, required: true },                   // username of the owner
  tempMax: { type: Number, default: 26, min: 0, max: 50 },   // auto: fan on at or above this °C
  humMax: { type: Number, default: 60, min: 0, max: 100 },   // auto: fan on at or above this humidity %
});

module.exports = Device;
