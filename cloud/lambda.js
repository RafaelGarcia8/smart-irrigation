// lambda.js: the same Express app inside AWS Lambda (handler: lambda.handler)
const serverless = require("serverless-http");
const app = require("./app");

// Images and fonts must be sent as binary through API Gateway
module.exports.handler = serverless(app, { binary: ["image/*", "font/*"] });
