// db.js: connects to MongoDB Atlas (zyBooks 8.5). The connection string comes from .env / Lambda settings.
const mongoose = require("mongoose");

mongoose.connect(process.env.MONGODB_URI);

module.exports = mongoose;
