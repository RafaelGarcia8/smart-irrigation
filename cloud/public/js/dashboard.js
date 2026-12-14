// js/dashboard.js: one card per room, refreshed by polling (zyBooks 8.7 "keeping the UI updated").
// Cards are built with DOM methods and textContent, so a room name can never inject HTML.
//
// Each card has two parts:
//   - a "live" part (temperature, humidity, mode, fan, auto rule, last update) rebuilt on every poll, and
//   - a "controls" part (mode switch, fan buttons, threshold form, command status) built once and kept,
//     so polling never wipes a number the user is typing or the status of a command in flight.
//
// Device control rule (required by the spec): the page NEVER shows an assumed state. Clicking a button
// only sends the command; the mode/fan/thresholds shown always come from the node's own readings.
// A command counts as done only when a reading newer than the command shows the expected state
// (see "Command confirmation" below).

const NORMAL_POLL_MS = 5000;     // nodes report every 5 s, so poll at the same rate normally
const FAST_POLL_MS = 2000;       // poll faster while a command waits for the node to confirm it
const CONFIRM_TIMEOUT_MS = 20000; // give up waiting for confirmation after 20 s
const STALE_MS = 30000;          // no reading for 30 s (6 missed reports) → probably offline

const cardsById = {};   // deviceId → { box, title, live, status, buttons[], fields{}, saveBtn, station }
const pending = {};     // deviceId → the command waiting for confirmation (one at a time per room)
let pollTimer = null;
let polling = false;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// A reading's value with its unit, or "no reading" if the node sent null
function show(value, unit) {
  return value === null || value === undefined ? "no reading" : value + unit;
}

// "12 s ago", "3 min ago", or the date and time for anything older than an hour
function ago(ts) {
  const seconds = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (seconds < 60) return seconds + " s ago";
  if (seconds < 3600) return Math.round(seconds / 60) + " min ago";
  return new Date(ts).toLocaleString();
}

// The readings report the fan as 0/1; treat anything truthy as "on"
function isOn(value) {
  return value === true || value === 1 || value === "1";
}

// Current threshold: the value the node reports wins (it's what the node actually uses),
// then the value saved on the device record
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
    live.appendChild(el("p", "notice", station.readingsError + ". The room is registered; its data will show once AWS is reachable."));
    return;
  }
  if (!r) {
    live.appendChild(el("p", "muted", "No readings yet. Is the node powered and near the gateway?"));
    return;
  }

  const readings = el("div", "readings");
  readings.appendChild(el("p", "big", "Temp " + show(r.temp, " °C")));
  readings.appendChild(el("p", "big", "Humidity " + show(r.hum, " %")));
  live.appendChild(readings);

  // Mode and fan state, exactly as the node reported them
  const status = el("p", "status-row");
  status.appendChild(el("span", "status" + (r.mode === "manual" ? " manual" : ""), "Mode: " + (r.mode || "unknown")));
  if (r.fan !== undefined) {
    status.appendChild(el("span", "status" + (isOn(r.fan) ? " on" : ""), "Fan: " + (isOn(r.fan) ? "on" : "off")));
  }
  live.appendChild(status);

  // The automatic rule in plain words
  const tempMax = setting(station, "tempMax");
  const humMax = setting(station, "humMax");
  const parts = [];
  if (tempMax !== undefined && tempMax !== null) parts.push(tempMax + " °C");
  if (humMax !== undefined && humMax !== null) parts.push(humMax + " % humidity");
  if (parts.length) {
    live.appendChild(el("p", "muted", "Auto rule: the fan turns on at " + parts.join(" or ") +
      (r.mode === "manual" ? " (not applied while in manual)" : "")));
  }

  // Last update time, with a warning when the node has gone quiet
  const stale = Date.now() - r.ts > STALE_MS;
  const when = new Date(r.ts).toLocaleTimeString();
  live.appendChild(el("p", stale ? "error" : "muted",
    stale ? "Offline? Last update " + when + " (" + ago(r.ts) + "). The node or gateway may be offline."
          : "Last update " + when + " (" + ago(r.ts) + ")"));
}

// ---------- Controls part of a card (built once per card) ----------

function button(text, className, onClick) {
  const b = el("button", className, text);
  b.type = "button";
  b.addEventListener("click", onClick);
  return b;
}

// Threshold fields, with the same limits the API enforces (decimals allowed)
const FIELDS = {
  tempMax: { label: "Fan on at temperature (°C)", min: 0, max: 50, step: "0.5" },
  humMax: { label: "Fan on at humidity (%)", min: 0, max: 100, step: "1" },
};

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

  // Fan on / off. The node switches itself to manual when it gets a fan command,
  // so the sensor rule doesn't immediately undo the user's choice; "Auto" hands control back.
  const fanRow = el("div", "control-row");
  fanRow.appendChild(el("span", "control-label", "Fan"));
  const onBtn = button("Fan on", null, function () {
    sendCommand(id, { cmd: "fan", on: true }, "turn the fan on");
  });
  const offBtn = button("Fan off", "secondary", function () {
    sendCommand(id, { cmd: "fan", on: false }, "turn the fan off");
  });
  fanRow.appendChild(onBtn);
  fanRow.appendChild(offBtn);
  controls.appendChild(fanRow);
  controls.appendChild(el("p", "muted hint", "Turning the fan on or off switches the room to manual. Press Auto to let the sensors control the fan again."));

  entry.buttons = [entry.autoBtn, entry.manualBtn, onBtn, offBtn];

  // Threshold form (auto mode turns the fan on at either threshold)
  const form = el("form", "settings");
  form.noValidate = true;   // we validate ourselves so the message is clear
  form.appendChild(el("h3", null, "Automatic thresholds"));
  entry.fields = {};
  Object.keys(FIELDS).forEach(function (name) {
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
    // Once the user edits a field, polling stops overwriting it until the change is confirmed
    input.addEventListener("input", function () { input.dataset.dirty = "1"; });
    entry.fields[name] = input;
    form.appendChild(label);
    form.appendChild(input);
  });
  const save = el("button", null, "Save thresholds");
  save.type = "submit";
  form.appendChild(save);
  entry.saveBtn = save;

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    // Send only the fields that have a value, as numbers (the API rejects strings and extra fields)
    const body = {};
    for (const name of Object.keys(FIELDS)) {
      const f = FIELDS[name];
      const raw = entry.fields[name].value.trim();
      if (raw === "") continue;
      const n = Number(raw);
      if (!Number.isFinite(n) || n < f.min || n > f.max) {
        setStatus(entry, "fail", f.label + " must be a number from " + f.min + " to " + f.max + ".");
        entry.fields[name].focus();
        return;
      }
      body[name] = n;
    }
    if (Object.keys(body).length === 0) {
      setStatus(entry, "fail", "Enter a temperature or humidity threshold first.");
      return;
    }
    sendSettings(id, body);
  });
  controls.appendChild(form);

  // Command feedback line: "Sent…", "Confirmed…", or an error
  entry.status = el("p", "cmd-status");
  entry.status.setAttribute("role", "status");
  entry.status.setAttribute("aria-live", "polite");
  controls.appendChild(entry.status);

  return controls;
}

// Refresh the parts of the controls that depend on the latest reading
function updateControls(entry) {
  const station = entry.station;

  // Put the current thresholds in the form, unless the user is editing that field
  Object.keys(entry.fields).forEach(function (name) {
    const input = entry.fields[name];
    const value = setting(station, name);
    if (!input.dataset.dirty && document.activeElement !== input && value !== undefined && value !== null) {
      input.value = value;
    }
  });

  // Highlight the mode the node REPORTS (not the one last clicked)
  const mode = station.latest ? station.latest.mode : null;
  entry.autoBtn.setAttribute("aria-pressed", String(mode === "auto"));
  entry.manualBtn.setAttribute("aria-pressed", String(mode === "manual"));

  setBusy(entry, Boolean(pending[station.deviceId]));
}

// Disable a card's buttons while its command is pending, so commands can't pile up
function setBusy(entry, busy) {
  entry.buttons.concat([entry.saveBtn]).forEach(function (b) { b.disabled = busy; });
}

function setStatus(entry, kind, text) {
  entry.status.className = "cmd-status" + (kind ? " " + kind : "");
  entry.status.textContent = text;
}

// ---------- Command confirmation ----------
//
// How a command is confirmed (spec: "after a command it shows the state the device reports"):
//   1. The command API answers 202 with sentAt = when it published to irrigation/<id>/command.
//      202 only means "published to AWS IoT", not "the node did it", so we show
//      "Sent — waiting for PLANT-0x to confirm…" and change NOTHING in the displayed state.
//      (The settings API answers 200 without sentAt; we use the time just before the request.)
//   2. We remember what the node should report afterwards (an `expect` test on a reading) and
//      poll every 2 s instead of 5 s. The node sends a reading right after any change.
//   3. On each poll we fetch the room's recent readings and look for one stamped AFTER sentAt
//      (older readings were taken before the command arrived, so they prove nothing) that passes
//      `expect`. Several readings are checked, not just the newest, so a quick on-then-off isn't missed.
//   4. Found → "Confirmed by the node". Not found within 20 s → tell the user the node hasn't
//      confirmed (the gateway or node may be offline). The card only ever shows the reported state.

// What a reading must show for each command to count as carried out
function expectationFor(command) {
  if (command.cmd === "mode") {
    return function (r) { return r.mode === command.mode; };
  }
  if (command.cmd === "fan") {
    // A fan command also puts the node in manual, so both must be reported
    return function (r) { return r.fan !== undefined && isOn(r.fan) === command.on && r.mode === "manual"; };
  }
  // Thresholds: every value we sent must come back in the reading (allow for decimal rounding)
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
    setStatus(entry, "ok", "Confirmed by " + deviceId + ": " + p.what + " done.");
    setBusy(entry, false);
  } else if (Date.now() - p.startedAt > CONFIRM_TIMEOUT_MS) {
    delete pending[deviceId];
    setStatus(entry, "fail", deviceId + " hasn't confirmed the command to " + p.what + " after " +
      CONFIRM_TIMEOUT_MS / 1000 + " s. The gateway or the node may be offline; the card shows the last state it reported." +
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
  if (pending[deviceId]) return;   // one command at a time per room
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

// PUT /api/devices/:id/settings with tempMax and/or humMax (numbers only)
async function sendSettings(deviceId, values) {
  const entry = cardsById[deviceId];
  if (pending[deviceId]) return;
  setBusy(entry, true);
  setStatus(entry, "pending", "Saving thresholds…");
  const before = Date.now();
  try {
    const reply = await api("/devices/" + encodeURIComponent(deviceId) + "/settings", {
      method: "PUT",
      body: JSON.stringify(values),
    });
    // The API saves the settings in MongoDB, then publishes them to the node.
    // published:false means they were saved but AWS IoT couldn't be reached, so nothing was sent
    // and there is nothing for the node to confirm: show the API's warning instead of waiting.
    if (reply && reply.published === false) {
      setStatus(entry, "fail", reply.warning || "Settings saved, but the room's node couldn't be reached. Save them again when it's online.");
      setBusy(entry, false);
      return;
    }
    // The settings reply has no sentAt (only commands do), so `before` (just before the request)
    // marks which readings are new enough to confirm the change.
    const what = "change the thresholds to " + Object.keys(values).map(function (k) {
      return k + " " + values[k];
    }).join(", ");
    startPending(deviceId, what, expectationFor({ cmd: "settings", values: values }), toMs(reply && reply.sentAt, before));
  } catch (ex) {
    if (handleAuthError(ex)) return;
    setStatus(entry, "fail", "Couldn't save the thresholds: " + ex.message);
    setBusy(entry, false);
  }
}

// ---------- Cards and polling ----------

// Create the card for a room the first time we see it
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
    error.textContent = "Can't load your rooms: " + ex.message +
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
    cards.appendChild(el("p", "muted", "You haven't added a room yet. Add one below."));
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

  // Add-room form (users register each node by its ID)
  const form = document.querySelector("#addForm");
  const addError = document.querySelector("#addError");
  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    addError.textContent = "";
    const deviceId = form.deviceId.value.trim().toUpperCase();
    form.deviceId.value = deviceId;
    if (!form.checkValidity()) {
      addError.textContent = "Node IDs look like PLANT-01.";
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
