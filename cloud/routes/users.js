// routes/users.js: register and log in (zyBooks 9.2–9.3)
const jwt = require("jwt-simple");
const bcrypt = require("bcryptjs");
const User = require("../models/user");
const router = require("express").Router();

// POST /api/users  { username, password } → 201
router.post("/users", async function (req, res) {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: "Missing username and/or password" });
  }
  if (await User.findOne({ username })) {
    return res.status(400).json({ error: "That username is taken" });
  }
  await User.create({ username, passwordHash: bcrypt.hashSync(password, 10) });
  res.sendStatus(201);
});

// POST /api/auth  { username, password } → { token }
router.post("/auth", async function (req, res) {
  const user = await User.findOne({ username: req.body.username });
  if (!user) {
    return res.status(401).json({ error: "Bad username" });
  }
  if (!bcrypt.compareSync(req.body.password || "", user.passwordHash)) {
    return res.status(401).json({ error: "Bad password" });
  }
  const token = jwt.encode({ username: user.username }, process.env.JWT_SECRET);
  res.json({ token });
});

module.exports = router;
