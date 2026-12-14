// js/dashboard.js: one card per station, refreshed by polling (zyBooks 8.7 "keeping the UI updated").
// Cards are built with DOM methods and textContent, so a station name can never inject HTML.
//
// Each card has two parts:
//   - a "live" part (readings, mode, outputs, settings, last update) rebuilt on every poll, and
//   - a "controls" part (mode switch, pump buttons, settings form, command status) built once and kept,
//     so polling never wipes a number the user is typing or the status of a command in flight.
//
// Device control rule (required by the spec): the page NEVER shows an assumed state. Clicking a button
// only sends the command; the mode/pump/LED/settings shown always come from the station's own readings.
// A command counts as done only when a reading newer than the command shows the expected state
// (see "Command confirmation" below).

const NORMAL_POLL_MS = 5000;     // stations report every 5 s, so poll at the same rate normally
const FAST_POLL_MS = 2000;       // poll faster while a command waits for the station to confirm it
const CONFIRM_TIMEOUT_MS = 20000; // give up waiting for confirmation after 20 s
const STALE_MS = 30000;          // no reading for 30 s (6 missed reports) → probably offline

const cardsById = {};   // deviceId → { box, live, status, buttons[], form, formKind, station }
const pending = {};     // deviceId → the command waiting for confirmation (one at a time per station)
let pollTimer = null;
let polling = false;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// A reading's value with its unit, or "no reading" if the station sent null
function show(value, unit) {
  return value === null ? "no reading" : value + unit;
}

// "12 s ago", "3 min ago", or the date and time for anything older than an hour
function ago(ts) {
  const seconds = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (seconds < 60) return seconds + " s ago";
  if (seconds < 3600) return Math.round(seconds / 60) + " min ago";
  return new Date(ts).toLocaleString();
}

// The readings report outputs as 0/1; treat anything truthy as "on"
function isOn(value) {
  return value === true || value === 1 || value === "1";
}

// Which settings a station has: a temperature station (sends temp) uses tempMax,
// a pump station uses soilMin/doseSec. Before the first reading we assume a pump station.
function stationKind(r) {
  if (r && r.temp !== undefined && r.soil === undefined) return "temp";
  return "pump";
}

// Current settings: the value the station reports wins, then the saved device record
function setting(station, name) {
  const r = station.latest;
  if (r && r[name] !== undefined && r[name] !== null) return r[name];
  return station[name];
}

// ---------- Live part of a card (rebuilt on every poll) ----------

function fillLive(live, station) {
  live.textContent = "";
  const r = station.latest;

  if (station.readingsError) {
    live.appendChild(el("p", "notice", station.readingsError + ". The station is registered; its data will show once AWS is reachable."));
    return;
  }
  if (!r) {
    live.appendChild(el("p", "muted", "No readings yet. Is the station powered and near the gateway?"));
    return;
  }

  // Readings: show whatever the station measures (temp station: temp/hum; pump station: soil/water)
  const readings = el("div", "readings");
  if (r.temp !== undefined) readings.appendChild(el("p", "big", "Temp " + show(r.temp, " °C")));
  if (r.hum !== undefined) readings.appendChild(el("p", "big", "Humidity " + show(r.hum, " %")));
  if (r.soil !== undefined) readings.appendChild(el("p", "big", "Soil " + show(r.soil, " %")));
  if (r.water !== undefined) readings.appendChild(el("p", "big", "Water left " + show(r.water, " %")));
  live.appendChild(readings);

  // Mode and output state, exactly as the station reported them
  const status = el("p", "status-row");
  status.appendChild(el("span", "status" + (r.mode === "manual" ? " manual" : ""), "Mode: " + (r.mode || "unknown")));
  if (r.pump !== undefined) {
    status.appendChild(el("span", "status" + (isOn(r.pump) ? " on" : ""), "Pump: " + (isOn(r.pump) ? "on" : "off")));
  }
  if (r.led !== undefined) {   // milestone output: LED on = "too hot" (temp station) or "needs water" (soil station)
    // The reason "hot"/"dry" only holds in auto mode; in manual the LED is on because the user ran the output
    let ledText = "off";
    if (isOn(r.led)) {
      if (r.mode === "auto") ledText = r.temp !== undefined ? "on (hot)" : "on (dry)";
      else if (r.mode === "manual") ledText = "on (manual)";
      else ledText = "on";
    }
    status.appendChild(el("span", "status" + (isOn(r.led) ? " on" : ""), "LED: " + ledText));
  }
  live.appendChild(status);

  // Automatic-control settings in plain words
  if (stationKind(r) === "temp") {
    const tempMax = setting(station, "tempMax");
    if (tempMax !== undefined) live.appendChild(el("p", "muted", "Auto rule: the LED turns on above " + tempMax + " °C"));
  } else {
    const soilMin = setting(station, "soilMin");
    const doseSec = setting(station, "doseSec");
    if (soilMin !== undefined) {
      live.appendChild(el("p", "muted", "Auto rule: water for " + doseSec + " s when soil drops below " + soilMin + " %"));
    }
  }

  // Last update time, with a warning when the station has gone quiet
  const stale = Date.now() - r.ts > STALE_MS;
  const when = new Date(r.ts).toLocaleTimeString();
  live.appendChild(el("p", stale ? "error" : "muted",
    stale ? "Last update " + when + " (" + ago(r.ts) + "). The station or gateway may be offline."
          : "Last update " + when + " (" + ago(r.ts) + ")"));
}

// ---------- Controls part of a card (built once per card) ----------

function button(text, className, onClick) {
  const b = el("button", className, text);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

function buildControls(entry) {
  const id = entry.station.deviceId;
  const controls = el("div", "controls");

  // Auto / Manual switch. aria-pressed follows the REPORTED mode (set in updateControls), not the click.
  const modeRow = el("div", "control-row");
  modeRow.appendChild(el("span", "control-label", "Mode"));
  const seg = el("div", "segmented");
  entry.autoBtn = button("Auto", "seg", function () {
    sendCommand(id, { cmd: "mode", mode: "auto" }, "switch to auto");
  });
  entry.manualBtn = button("Manual", "seg", function () {
    sendCommand(id, { cmd: "mode", mode: "manual" }, "switch to manual");
  });
  seg.appendChild(entry.autoBtn);
  seg.appendChild(entry.manualBtn);
  modeRow.appendChild(seg);
  controls.appendChild(modeRow);

  // Pump: run for 1–15 s, stop, or hand control back to the sensor rule
  const pumpRow = el("div", "control-row");
  const secLabel = el("label", "control-label", "Run for (s)");
  const sec = el("input", "sec-input");
  sec.type = "number";
  sec.min = "1";
  sec.max = "15";
  sec.step = "1";
  sec.value = "5";
  sec.id = "sec-" + id;
  secLabel.htmlFor = sec.id;
  pumpRow.appendChild(secLabel);
  pumpRow.appendChild(sec);
  const runBtn = button("Run pump", null, function () {
    const n = Number(sec.value);
    if (!Number.isInteger(n) || n < 1 || n > 15) {   // same limits as the API and the firmware
      setStatus(entry, "fail", "Pump time must be a whole number from 1 to 15 seconds.");
      return;
    }
    sendCommand(id, { cmd: "pump", on: true, sec: n }, "run the pump for " + n + " s");
  });
  const stopBtn = button("Stop pump", "secondary", function () {
    sendCommand(id, { cmd: "pump", on: false }, "stop the pump");
  });
  const autoBtn = button("Back to auto", "secondary", function () {
    sendCommand(id, { cmd: "mode", mode: "auto" }, "go back to auto");
  });
  pumpRow.appendChild(runBtn);
  pumpRow.appendChild(stopBtn);
  pumpRow.appendChild(autoBtn);
  controls.appendChild(pumpRow);

  entry.buttons = [entry.autoBtn, entry.manualBtn, runBtn, stopBtn, autoBtn];
  entry.inputs = [sec];

  // Settings form (fields depend on the station type; see buildSettingsForm)
  entry.formHolder = el("div");
  controls.appendChild(entry.formHolder);

  // Command feedback line: "Sent…", "Confirmed…", or an error
  entry.status = el("p", "cmd-status");
  entry.status.setAttribute("role", "status");
  entry.status.setAttribute("aria-live", "polite");
  controls.appendChild(entry.status);

  return controls;
}

// Field definitions, with the same limits the API enforces
const FIELDS = {
  soilMin: { label: "Water when soil is below (%)", min: 0, max: 100, step: "1", integer: true },
  doseSec: { label: "Seconds of water per dose", min: 1, max: 15, step: "1", integer: true },
  tempMax: { label: "LED on above (°C)", min: 0, max: 60, step: "0.5", integer: false },
};

function buildSettingsForm(entry, kind) {
  const id = entry.station.deviceId;
  const names = kind === "temp" ? ["tempMax"] : ["soilMin", "doseSec"];
  const form = el("form", "settings");
  form.noValidate = true;   // we validate ourselves so the message is clear
  form.appendChild(el("h3", null, "Automatic settings"));

  entry.fields = {};
  names.forEach(function (name) {
    const f = FIELDS[name];
    const label = el("label", null, f.label);
    const input = el("input");
    input.type = "number";
    input.name = name;
    input.min = String(f.min);
    input.max = String(f.max);
    input.step = f.step;
    input.id = name + "-" + id;
    label.htmlFor = input.id;
    // Once the user edits a field, polling stops overwriting it until the change is sent
    input.addEventListener("input", function () { input.dataset.dirty = "1"; });
    entry.fields[name] = input;
    form.appendChild(label);
    form.appendChild(input);
  });

  const save = el("button", null, "Save settings");
  save.type = "submit";
  form.appendChild(save);

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    const body = {};
    for (const name of names) {
      const f = FIELDS[name];
      const raw = entry.fields[name].value.trim();
      const n = Number(raw);
      if (raw === "" || Number.isNaN(n) || n < f.min || n > f.max || (f.integer && !Number.isInteger(n))) {
        setStatus(entry, "fail", f.label + " must be " + (f.integer ? "a whole number" : "a number") +
          " from " + f.min + " to " + f.max + ".");
        entry.fields[name].focus();
        return;
      }
      body[name] = n;
    }
    sendSettings(id, body);
  });

  entry.formHolder.textContent = "";
  entry.formHolder.appendChild(form);
  entry.form = form;
  entry.formKind = kind;
  entry.saveBtn = save;
}

// Refresh the parts of the controls that depend on the latest reading
function updateControls(entry) {
  const station = entry.station;
  const r = station.latest;
  const kind = stationKind(r);
  if (entry.formKind !== kind) buildSettingsForm(entry, kind);

  // Put the current settings in the form, unless the user is editing that field
  Object.keys(entry.fields).forEach(function (name) {
    const input = entry.fields[name];
    const value = setting(station, name);
    if (!input.dataset.dirty && document.activeElement !== input && value !== undefined && value !== null) {
      input.value = value;
    }
  });

  // Highlight the mode the station REPORTS (not the one last clicked)
  const mode = r ? r.mode : null;
  entry.autoBtn.setAttribute("aria-pressed", String(mode === "auto"));
  entry.manualBtn.setAttribute("aria-pressed", String(mode === "manual"));

  setBusy(entry, Boolean(pending[station.deviceId]));
}

// Disable a card's buttons and inputs while its command is pending, so commands can't pile up
function setBusy(entry, busy) {
  entry.buttons.concat(entry.inputs, entry.saveBtn ? [entry.saveBtn] : []).forEach(function (b) {
    b.disabled = busy;
  });
}

function setStatus(entry, kind, text) {
  entry.status.className = "cmd-status" + (kind ? " " + kind : "");
  entry.status.textContent = text;
}

// ---------- Command confirmation ----------
//
// How a command is confirmed (spec: "after a command it shows the state the device reports"):
//   1. The API answers 202 with sentAt = when it published the command to irrigation/<id>/command.
//      202 only means "published to AWS IoT", not "the station did it", so we show
//      "Sent — waiting for PLANT-0x to confirm…" and change NOTHING in the displayed state.
//   2. We remember what the station should report afterwards (an `expect` test on a reading) and
//      poll every 2 s instead of 5 s. The station sends a reading right after any change.
//   3. On each poll we fetch the station's recent readings and look for one stamped AFTER sentAt
//      (older readings were taken before the command arrived, so they prove nothing) that passes
//      `expect`. We check several readings, not just the newest, because a short pump run can start
//      and finish between two polls; the "pump on" reading would otherwise be missed.
//   4. Found → "Confirmed by the station". Not found within 20 s → tell the user the station hasn't
//      confirmed (the gateway or station may be offline). The card only ever shows the reported state.

// What a reading must show for each command to count as carried out
function expectationFor(command) {
  if (command.cmd === "mode") {
    return function (r) { return r.mode === command.mode; };
  }
  if (command.cmd === "pump" && command.on) {
    return function (r) { return isOn(r.pump); };
  }
  if (command.cmd === "pump") {
    return function (r) { return r.pump !== undefined && !isOn(r.pump); };
  }
  // Settings: every value we sent must come back in the reading (tempMax is a decimal, so allow rounding)
  return function (r) {
    return Object.keys(command.values).every(function (name) {
      return r[name] !== undefined && r[name] !== null && Math.abs(Number(r[name]) - command.values[name]) < 0.05;
    });
  };
}

// The API's sentAt may be ms or an ISO string; fall back to our own clock if it's missing
function toMs(sentAt, fallback) {
  if (typeof sentAt === "number") return sentAt;
  const parsed = Date.parse(sentAt);
  return Number.isNaN(parsed) ? fallback : parsed;
}

// Start waiting for the station to confirm a command the API accepted
function startPending(deviceId, what, expect, sentAt) {
  const entry = cardsById[deviceId];
  pending[deviceId] = { what: what, expect: expect, sentAt: sentAt, startedAt: Date.now() };
  setStatus(entry, "pending", "Sent — waiting for " + deviceId + " to confirm…");
  setBusy(entry, true);
  schedulePoll(0);   // check right away, then every 2 s while pending
}

// Called on every poll for each station with a pending command
async function checkPending(deviceId) {
  const p = pending[deviceId];
  const entry = cardsById[deviceId];
  if (!p || !entry) return;

  let confirmed = false;
  try {
    // Newest first; 10 readings cover well over the 20 s window even with extra reports after changes
    const readings = await api("/devices/" + encodeURIComponent(deviceId) + "/readings?limit=10");
    confirmed = readings.some(function (r) { return r.ts > p.sentAt && p.expect(r); });
  } catch (ex) {
    // Can't read readings right now; keep waiting until the timeout and say why if it runs out
    p.lastError = ex.message;
  }

  if (confirmed) {
    delete pending[deviceId];
    Object.keys(entry.fields || {}).forEach(function (name) { delete entry.fields[name].dataset.dirty; });
    setStatus(entry, "ok", "Confirmed by the station: " + p.what + " done.");
    setBusy(entry, false);
  } else if (Date.now() - p.startedAt > CONFIRM_TIMEOUT_MS) {
    delete pending[deviceId];
    setStatus(entry, "fail", deviceId + " hasn't confirmed the command to " + p.what + " after " +
      CONFIRM_TIMEOUT_MS / 1000 + " s. The gateway or the station may be offline; the card shows the last state it reported." +
      (p.lastError ? " (Readings error: " + p.lastError + ")" : ""));
    setBusy(entry, false);
  }
}

// If the token is rejected, send the user back to log in
function handleAuthError(ex) {
  if (ex.message === "Invalid JWT" || ex.message === "Missing X-Auth header") {
    logout();
    return true;
  }
  return false;
}

// POST /api/devices/:id/command with exactly one command object
async function sendCommand(deviceId, command, what) {
  const entry = cardsById[deviceId];
  if (pending[deviceId]) return;   // one command at a time per station
  setBusy(entry, true);
  setStatus(entry, "pending", "Sending the command to " + what + "…");
  const before = Date.now();
  try {
    const reply = await api("/devices/" + encodeURIComponent(deviceId) + "/command", {
      method: "POST",
      body: JSON.stringify(command),
    });
    startPending(deviceId, what, expectationFor(command), toMs(reply && reply.sentAt, before));
  } catch (ex) {
    if (handleAuthError(ex)) return;
    setStatus(entry, "fail", "Couldn't send the command to " + what + ": " + ex.message);
    setBusy(entry, false);
  }
}

// PUT /api/devices/:id/settings with the fields for this station type
async function sendSettings(deviceId, values) {
  const entry = cardsById[deviceId];
  if (pending[deviceId]) return;
  setBusy(entry, true);
  setStatus(entry, "pending", "Saving settings…");
  const before = Date.now();
  try {
    const reply = await api("/devices/" + encodeURIComponent(deviceId) + "/settings", {
      method: "PUT",
      body: JSON.stringify(values),
    });
    // The API saves the settings in MongoDB, then publishes them to the station.
    // published:false means they were saved but AWS IoT couldn't be reached, so nothing was sent
    // and there is nothing for the station to confirm: show the API's warning instead of waiting.
    if (reply && reply.published === false) {
      setStatus(entry, "fail", reply.warning || "Settings saved, but the station couldn't be reached. Save them again when it's online.");
      setBusy(entry, false);
      return;
    }
    // The settings reply has no sentAt (only commands do), so `before` (just before the request)
    // marks which readings are new enough to confirm the change.
    const what = "change the settings to " + Object.keys(values).map(function (k) {
      return k + " " + values[k];
    }).join(", ");
    startPending(deviceId, what, expectationFor({ cmd: "settings", values: values }), toMs(reply && reply.sentAt, before));
  } catch (ex) {
    if (handleAuthError(ex)) return;
    setStatus(entry, "fail", "Couldn't save the settings: " + ex.message);
    setBusy(entry, false);
  }
}

// ---------- Cards and polling ----------

// Create the card for a station the first time we see it
function createCard(station) {
  const entry = { station: station };
  const box = el("article", "card");
  const title = el("h2", null, station.name + " ");
  title.appendChild(el("small", null, station.deviceId));
  box.appendChild(title);
  entry.live = el("div", "live");
  box.appendChild(entry.live);
  if (isLoggedIn()) box.appendChild(buildControls(entry));   // controls need a logged-in user (the API checks too)
  entry.box = box;
  entry.title = title;
  cardsById[station.deviceId] = entry;
  return entry;
}

async function refresh() {
  const cards = document.querySelector("#cards");
  const error = document.querySelector("#error");
  let stations;
  try {
    stations = await api("/devices");
    error.textContent = "";
  } catch (ex) {
    if (handleAuthError(ex)) return;
    error.textContent = "Can't load your stations: " + ex.message +
      ". Check your connection; the page keeps trying every few seconds and the cards below show the last data it got.";
    return;
  }

  // Remove the "Loading…" / "no stations" placeholder and cards for stations that are gone
  Array.from(cards.children).forEach(function (child) {
    if (!child.classList.contains("card")) child.remove();
  });
  const ids = stations.map(function (s) { return s.deviceId; });
  Object.keys(cardsById).forEach(function (id) {
    if (!ids.includes(id)) {
      cardsById[id].box.remove();
      delete cardsById[id];
      delete pending[id];
    }
  });
  if (stations.length === 0) {
    cards.appendChild(el("p", "muted", "You haven't added a station yet. Add one below."));
  }

  stations.forEach(function (s) {
    const entry = cardsById[s.deviceId] || createCard(s);
    entry.station = s;
    entry.title.firstChild.textContent = s.name + " ";
    fillLive(entry.live, s);
    if (entry.status) updateControls(entry);
    cards.appendChild(entry.box);   // appending an existing node just moves it, keeping the sorted order
  });
}

// One poll: refresh every card, then check any commands waiting for confirmation.
// Uses setTimeout (not setInterval) so a slow request never overlaps the next one.
async function poll() {
  if (polling) return;
  polling = true;
  try {
    await refresh();
    await Promise.all(Object.keys(pending).map(checkPending));
  } finally {
    polling = false;
    schedulePoll(Object.keys(pending).length ? FAST_POLL_MS : NORMAL_POLL_MS);
  }
}

function schedulePoll(ms) {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(poll, ms);
}

document.addEventListener("DOMContentLoaded", function () {
  if (!isLoggedIn()) {
    location.href = "login.html";
    return;
  }
  poll();

  // Add-station form (the milestone requires users to register a node)
  const form = document.querySelector("#addForm");
  const addError = document.querySelector("#addError");
  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    addError.textContent = "";
    const deviceId = form.deviceId.value.trim().toUpperCase();
    form.deviceId.value = deviceId;
    if (!form.checkValidity()) {
      addError.textContent = "Station IDs look like PLANT-01.";
      return;
    }
    try {
      await api("/devices", {
        method: "POST",
        body: JSON.stringify({ deviceId: deviceId, name: form.stationName.value.trim() }),
      });
      form.reset();
      schedulePoll(0);
    } catch (ex) {
      addError.textContent = ex.message;
    }
  });
});
