// server.js: local development (npm run dev → http://localhost:3000)
const app = require("./app");

app.listen(3000, function () {
  console.log("Listening on http://localhost:3000");
});
