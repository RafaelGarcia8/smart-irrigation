// app.js: the Express app (zyBooks 6.4, 8.4). server.js runs it locally; lambda.js runs it on AWS.
const express = require("express");
const morgan = require("morgan");

const app = express();
app.use(morgan("dev"));                            // log every request
app.use(express.static("public"));                 // HTML, CSS, JS, images
app.use(express.json());                           // JSON bodies → req.body
app.use(express.urlencoded({ extended: false }));  // form bodies → req.body

app.use("/api", require("./routes/users"));        // /api/users, /api/auth
app.use("/api", require("./routes/devices"));      // /api/devices/...
app.use("/api", require("./routes/assistant"));    // /api/assistant (read-only AI chat)

// Anything that throws ends up here as JSON instead of an HTML error page
app.use(function (err, req, res, next) {
  console.error(err);
  res.status(500).json({ error: "Server error" });
});

module.exports = app;
