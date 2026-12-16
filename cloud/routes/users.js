// routes/users.js: register and log in (zyBooks 9.2–9.3)
const jwt = require("jwt-simple");
const bcrypt = require("bcryptjs");
const User = require("../models/user");
const router = require("express").Router();
const { rateLimit, clientIp } = require("../lib/security");

const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,30}$/;   // the same rule as the form on register.html
const MAX_PASSWORD = 72;                 // bcrypt only uses the first 72 bytes of a password
const TOKEN_HOURS = 24;                  // a login token stops working after this long
const LOGIN_ERROR = "Wrong username or password";   // the same reply whichever of the two is wrong

// At most 20 tries per 15 minutes from one address, for logging in and for creating accounts:
// enough for a person, too slow for guessing passwords (see lib/security.js for its limits).
const limitLogins = rateLimit(20, 15 * 60 * 1000, clientIp);
const limitSignups = rateLimit(20, 15 * 60 * 1000, clientIp);

// A hash of a random string, compared against when the username doesn't exist, so a wrong
// username takes as long to reject as a wrong password (timing can't reveal which names exist).
const DUMMY_HASH = bcrypt.hashSync(String(Math.random()), 10);

// True if value is text of min..max characters. Checking the TYPE matters: a JSON body can
// carry an object like {"$ne": null} where text is expected, and passing that into a MongoDB
// query would turn "find this username" into "find any user" (NoSQL injection).
function isText(value, min, max) {
  return typeof value === "string" && value.length >= min && value.length <= max;
}

// POST /api/users  { username, password } → 201
router.post("/users", limitSignups, async function (req, res) {
  const { username, password } = req.body || {};
  if (!isText(username, 1, 30) || !USERNAME_PATTERN.test(username)) {
    return res.status(400).json({ error: "Usernames are 3 to 30 letters, numbers or _" });
  }
  if (!isText(password, 8, MAX_PASSWORD)) {
    return res.status(400).json({ error: "Passwords are 8 to " + MAX_PASSWORD + " characters" });
  }
  if (await User.findOne({ username })) {
    return res.status(400).json({ error: "That username is taken" });
  }
  await User.create({ username, passwordHash: bcrypt.hashSync(password, 10) });
  res.sendStatus(201);
});

// POST /api/auth  { username, password } → { token }
// The token carries the username and an expiry time (exp, in seconds); jwt-simple refuses an
// expired token when middleware/auth.js decodes it, and the pages then ask the user to log in again.
router.post("/auth", limitLogins, async function (req, res) {
  const { username, password } = req.body || {};
  if (!isText(username, 1, 100) || !isText(password, 1, 200)) {
    return res.status(401).json({ error: LOGIN_ERROR });
  }
  const user = await User.findOne({ username });
  const matches = bcrypt.compareSync(password, user ? user.passwordHash : DUMMY_HASH);
  if (!user || !matches) {
    return res.status(401).json({ error: LOGIN_ERROR });
  }
  const exp = Math.floor(Date.now() / 1000) + TOKEN_HOURS * 3600;
  const token = jwt.encode({ username: user.username, exp: exp }, process.env.JWT_SECRET, "HS256");
  res.json({ token });
});

module.exports = router;
