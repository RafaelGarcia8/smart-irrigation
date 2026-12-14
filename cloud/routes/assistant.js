// routes/assistant.js: the AI device assistant (extra credit).
//
// How it works, in order:
//   1. The auth middleware checks the X-Auth token, so only a logged-in user can ask.
//   2. We gather the data FIRST: the user's stations from MongoDB (name and automatic settings)
//      and each station's newest readings from DynamoDB (soil/temperature, mode, pump/LED state, time).
//   3. That data goes to Claude (Anthropic's LLM, model below) as a compact JSON block inside the
//      user message, together with the question. The system prompt tells Claude to answer only
//      from that JSON, to name the station it is talking about, and to say so plainly when the
//      data doesn't support an answer (for example, a weather forecast).
//   4. We return Claude's text answer, the station IDs it was given, and the model that answered.
//
// Read-only by design: this route only reads MongoDB and DynamoDB. Claude gets no tools, so it
// cannot publish MQTT commands or change settings; it can only produce text. Every change to a
// station still goes through the normal authenticated dashboard controls and command endpoints.
const router = require("express").Router();
const Anthropic = require("@anthropic-ai/sdk");
const auth = require("../middleware/auth");
const Device = require("../models/device");
const Reading = require("../models/reading");

// Claude Opus 5.5: Anthropic's current default model for the Claude API (per the claude-api docs).
// response.model is what we report to the page, since a server-side fallback may answer instead.
const MODEL = "claude-opus-5-5";
const READINGS_PER_DEVICE = 20;   // ~100 s of history at one reading every 5 s; keeps the prompt small
const MAX_QUESTION = 500;

// Kept identical on every request (device data goes in the user message), so it never changes.
const SYSTEM_PROMPT = [
  "You are the Smart Irrigation device assistant for an ECE 413 IoT project.",
  "Each request gives you a JSON block with the user's plant stations: their ID, name, automatic",
  "settings (soilMin = water when soil moisture % drops below it, doseSec = seconds of pumping per dose,",
  "tempMax = LED/actuator turns on above this temperature), and their most recent readings, newest first,",
  "with ISO times. \"now\" is the current server time.",
  "Rules:",
  "- Answer only from that JSON data. Do not guess or use outside knowledge about the plants or the weather.",
  "- Always name the station you are talking about by ID and name (for example \"PLANT-01 (Basil)\"),",
  "  and quote its actual numbers and times.",
  "- If the data does not contain what is needed to answer, say plainly that the station data doesn't",
  "  support an answer, and say what data is available instead.",
  "- If a station has a readingsError or no readings, say its data is unavailable.",
  "- You cannot change devices, modes, settings or the pump. If asked to, tell the user to use the",
  "  dashboard controls.",
  "- Keep answers to a few sentences of plain text, no Markdown.",
].join("\n");

// Created on first use, so a missing key gives a clean 503 instead of a crash at startup.
// new Anthropic() reads ANTHROPIC_API_KEY from the environment (set on the Lambda).
let client = null;
function getClient() {
  if (!client) {
    client = new Anthropic({
      timeout: 25 * 1000,   // API Gateway gives up at 30 s; answer (or fail cleanly) before that
      maxRetries: 1,
    });
  }
  return client;
}

// One station's context: its settings plus recent readings with readable times.
// If DynamoDB fails, the station is still included with a readingsError, so Claude can say
// "PLANT-02's data is unavailable" instead of the whole request failing.
async function deviceContext(d) {
  const settings = { soilMin: d.soilMin, doseSec: d.doseSec };
  if (d.tempMax !== undefined) settings.tempMax = d.tempMax;   // temperature-station variant
  const station = { deviceId: d.deviceId, name: d.name || d.deviceId, settings: settings };
  try {
    const items = await Reading.latest(d.deviceId, READINGS_PER_DEVICE);
    station.readings = items.map(function (r) {
      const { deviceId, ts, ...fields } = r;   // deviceId is already on the station
      return { time: new Date(Number(ts)).toISOString(), ...fields };
    });
  } catch (ex) {
    console.error("Assistant: readings unavailable for " + d.deviceId + ": " + ex.message);
    station.readingsError = "Readings could not be loaded from the database right now";
  }
  return station;
}

// Text from the answer's "text" blocks only (thinking/fallback blocks are skipped).
function answerText(response) {
  return response.content
    .filter(function (block) { return block.type === "text"; })
    .map(function (block) { return block.text; })
    .join("")
    .trim();
}

// SDK errors → HTTP status and a message the page can show. Most specific classes first:
// APIConnectionTimeoutError extends APIConnectionError, and both extend APIError.
function apiFailure(ex) {
  if (ex instanceof Anthropic.AuthenticationError || ex instanceof Anthropic.PermissionDeniedError) {
    return [503, "The assistant is not configured correctly"];
  }
  if (ex instanceof Anthropic.RateLimitError) {
    return [502, "The assistant is busy right now. Try again in a minute."];
  }
  if (ex instanceof Anthropic.OverloadedError) {
    return [502, "The AI service is overloaded right now. Try again shortly."];
  }
  if (ex instanceof Anthropic.APIConnectionTimeoutError) {
    return [502, "The assistant took too long to answer. Try again."];
  }
  if (ex instanceof Anthropic.APIConnectionError) {
    return [502, "Couldn't reach the AI service. Try again."];
  }
  if (ex instanceof Anthropic.BadRequestError) {
    return [502, "The AI service rejected the request"];
  }
  if (ex instanceof Anthropic.APIError) {
    return [502, "The AI service had an error. Try again."];
  }
  return null;   // not an SDK error: let Express's error handler return 500
}

// POST /api/assistant  { question } → { answer, devices: [ids], model }
router.post("/assistant", auth, async function (req, res) {
  const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
  if (question.length < 1 || question.length > MAX_QUESTION) {
    return res.status(400).json({ error: "Ask a question of 1 to " + MAX_QUESTION + " characters" });
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(503).json({ error: "The assistant is not configured" });
  }

  // Step 2: gather real data before asking the LLM. lean() keeps any stored field (e.g. tempMax).
  const devices = await Device.find({ owner: req.username }).sort({ deviceId: 1 }).lean();
  const stations = await Promise.all(devices.map(deviceContext));
  const context = { now: new Date().toISOString(), stations: stations };

  // Step 3: ask Claude. The data and question share the user message; the system prompt is fixed.
  const userMessage =
    "<station_data>\n" + JSON.stringify(context) + "\n</station_data>\n\n" +
    "Question: " + question;

  let response;
  try {
    response = await getClient().beta.messages.create({
      model: MODEL,
      max_tokens: 4096,
      // No `thinking` param: Opus 5.5 always uses adaptive thinking (disabling it returns 400).
      // Low effort: short factual answers, and it keeps us well under API Gateway's 30 s limit.
      output_config: { effort: "low" },
      // If a safety classifier declines, the API retries on Anthropic's recommended fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userMessage }],
    });
  } catch (ex) {
    const failure = apiFailure(ex);
    if (!failure) throw ex;
    // Log only the class and status: never the key or the prompt.
    console.error("Assistant: Claude API error " + ex.constructor.name + " " + (ex.status || ""));
    return res.status(failure[0]).json({ error: failure[1] });
  }

  // Step 4: reply. A refusal (even after the fallback) becomes a polite answer, not an error.
  let answer;
  if (response.stop_reason === "refusal") {
    answer = "Sorry, I can't answer that one. Try asking about your stations' readings, mode or pump.";
  } else {
    answer = answerText(response) || "Sorry, I couldn't come up with an answer. Try rephrasing the question.";
  }
  res.json({
    answer: answer,
    devices: stations.map(function (s) { return s.deviceId; }),
    model: response.model,
  });
});

module.exports = router;
