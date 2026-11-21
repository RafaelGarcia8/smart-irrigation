// js/dashboard.js: one card per station, refreshed every 5 s by polling (zyBooks 8.7 "keeping the UI updated").
// Cards are built with DOM methods and textContent, so a station name can never inject HTML.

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

// "12 s ago", "3 min ago", ...
function ago(ts) {
  const seconds = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (seconds < 60) return seconds + " s ago";
  if (seconds < 3600) return Math.round(seconds / 60) + " min ago";
  return new Date(ts).toLocaleString();
}

function card(station) {
  const box = el("article", "card");
  const title = el("h2", null, station.name + " ");
  title.appendChild(el("small", null, station.deviceId));
  box.appendChild(title);

  const r = station.latest;
  if (station.readingsError) {
    box.appendChild(el("p", "notice", station.readingsError + ". The station is registered; its data will show once AWS is reachable."));
  } else if (!r) {
    box.appendChild(el("p", "muted", "No readings yet. Is the station powered and near the gateway?"));
  } else {
    // Show whatever the station measures: the milestone station sends temp/hum, a soil station sends soil
    if (r.temp !== undefined) box.appendChild(el("p", "big", "Temp " + show(r.temp, " °C")));
    if (r.hum !== undefined) box.appendChild(el("p", null, "Humidity: " + show(r.hum, " %")));
    if (r.soil !== undefined) box.appendChild(el("p", "big", "Soil " + show(r.soil, " %")));
    if (r.water !== undefined) box.appendChild(el("p", null, "Water left: " + show(r.water, " %")));
    const status = el("p");
    status.appendChild(el("span", "status", "Mode: " + r.mode));
    status.appendChild(document.createTextNode(" "));
    status.appendChild(el("span", "status", "Pump: " + (r.pump ? "on" : "off")));
    if (r.led !== undefined) {   // milestone output: LED on = "too hot" (temp station) or "needs water" (soil station)
      status.appendChild(document.createTextNode(" "));
      status.appendChild(el("span", "status", "LED: " + (r.led ? (r.temp !== undefined ? "on (hot)" : "on (dry)") : "off")));
    }
    box.appendChild(status);
    if (r.tempMax !== undefined) box.appendChild(el("p", "muted", "The LED turns on above " + r.tempMax + " °C"));
    const stale = Date.now() - r.ts > 30000;   // no reading for 30 s → probably offline
    box.appendChild(el("p", stale ? "error" : "muted", (stale ? "Offline? Last update " : "Updated ") + ago(r.ts)));
  }
  return box;
}

async function refresh() {
  const cards = document.querySelector("#cards");
  const error = document.querySelector("#error");
  try {
    const stations = await api("/devices");
    cards.textContent = "";
    if (stations.length === 0) {
      cards.appendChild(el("p", "muted", "You haven't added a station yet. Add one below."));
    }
    stations.forEach(function (s) { cards.appendChild(card(s)); });
    error.textContent = "";
  } catch (ex) {
    if (ex.message === "Invalid JWT" || ex.message === "Missing X-Auth header") {
      logout();   // the saved token is no good; log in again
      return;
    }
    error.textContent = "Can't load your stations: " + ex.message;
  }
}

document.addEventListener("DOMContentLoaded", function () {
  if (!isLoggedIn()) {
    location.href = "login.html";
    return;
  }
  refresh();
  setInterval(refresh, 5000);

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
      refresh();
    } catch (ex) {
      addError.textContent = ex.message;
    }
  });
});
