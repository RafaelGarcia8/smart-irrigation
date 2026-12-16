// middleware/auth.js: protects a route with the token in the X-Auth header (zyBooks 9.2)
const jwt = require("jwt-simple");

module.exports = function (req, res, next) {
  if (!req.headers["x-auth"]) {
    return res.status(401).json({ error: "Missing X-Auth header" });
  }
  try {
    // HS256 is named so a token claiming another algorithm is refused; decode also refuses an expired token
    const decoded = jwt.decode(req.headers["x-auth"], process.env.JWT_SECRET, false, "HS256");
    req.username = decoded.username;   // routes use this to check who owns a station
    next();
  } catch (ex) {
    res.status(401).json({ error: "Invalid JWT" });
  }
};
