// lambda.js: the same Express app inside AWS Lambda (handler: lambda.handler)
const serverless = require("serverless-http");
const app = require("./app");

// Images and fonts must be sent as binary through API Gateway
module.exports.handler = serverless(app, { binary: ["image/*", "font/*"] });

// Safety net: log a rejected promise that nothing handled instead of letting it end the process
// (which would fail every request this instance is serving).
process.on("unhandledRejection", function (err) {
  console.error("Unhandled rejection:", err && err.message ? err.message : err);
});
