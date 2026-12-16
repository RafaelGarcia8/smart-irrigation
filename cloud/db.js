// db.js: connects to MongoDB Atlas (zyBooks 8.5). The connection string comes from .env / Lambda settings.
const mongoose = require("mongoose");

// A failed connection must never be an unhandled promise rejection: Node ends the process on
// one, and on Lambda that turns whatever request is in progress (even a static file) into a
// 500 from API Gateway. So the error is caught and logged, and the connection is tried again.
// maxPoolSize is small because every Lambda instance opens its own pool, and the free Atlas
// tier limits the total number of connections.
function connect() {
  mongoose
    .connect(process.env.MONGODB_URI, { maxPoolSize: 5, serverSelectionTimeoutMS: 8000 })
    .catch(function (err) {
      console.error("MongoDB connection failed, retrying in 5 s:", err.message);
      setTimeout(connect, 5000).unref();   // unref: a pending retry never keeps the process alive
    });
}
connect();

// Errors after the first connection (for example a dropped socket) are logged, not thrown.
mongoose.connection.on("error", function (err) {
  console.error("MongoDB error:", err.message);
});

module.exports = mongoose;
