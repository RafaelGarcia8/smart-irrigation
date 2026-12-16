// app.js: the Express app (zyBooks 6.4, 8.4). server.js runs it locally; lambda.js runs it on AWS.
const express = require("express");
const morgan = require("morgan");

const { securityHeaders } = require("./lib/security");

const app = express();
app.disable("x-powered-by");                       // don't advertise which server software this is
app.use(morgan("dev"));                            // log every request
app.use(securityHeaders);                          // strict browser rules on every response (lib/security.js)
app.use(express.static("public"));                 // HTML, CSS, JS, images
// Bodies are small JSON objects, so anything over 10 kB is refused (413) before it is parsed.
// No CORS headers are sent anywhere, so a page on another site cannot read this API from a browser.
app.use(express.json({ limit: "10kb" }));                           // JSON bodies → req.body
app.use(express.urlencoded({ extended: false, limit: "10kb" }));    // form bodies → req.body

app.use("/api", require("./routes/users"));        // /api/users, /api/auth
app.use("/api", require("./routes/devices"));      // /api/devices/...
app.use("/api", require("./routes/assistant"));    // /api/assistant (read-only AI chat)

// Anything that throws ends up here as JSON instead of an HTML error page
// The reply never includes the error's message or stack trace; those go to the server log only.
app.use(function (err, req, res, next) {
  if (err.type === "entity.too.large") return res.status(413).json({ error: "Request body too large" });
  if (err.type === "entity.parse.failed") return res.status(400).json({ error: "The request body is not valid JSON" });
  console.error(err);
  res.status(500).json({ error: "Server error" });
});

module.exports = app;
