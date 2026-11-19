// models/user.js: one document per account (zyBooks 9.3). Only the bcrypt hash is stored, never the password.
const db = require("../db");

const User = db.model("User", {
  username: { type: String, required: true, unique: true },
  passwordHash: { type: String, required: true },
});

module.exports = User;
