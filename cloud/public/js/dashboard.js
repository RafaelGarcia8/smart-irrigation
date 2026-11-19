// js/dashboard.js: one card per station, refreshed every 5 s by polling (zyBooks 8.7 "keeping the UI updated").
// Cards are built with DOM methods and textContent, so a station name can never inject HTML.

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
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
    box.appendChild(el("p", "big", "Soil " + r.soil + " %"));
    if (r.water !== undefined) box.appendChild(el("p", null, "Water left: " + r.water + " %"));
    const status = el("p");
    status.appendChild(el("span", "status", "Mode: " + r.mode));
    status.appendChild(document.createTextNode(" "));
    status.appendChild(el("span", "status", "Pump: " + (r.pump ? "on" : "off")));
    if (r.led !== undefined) {   // milestone output: LED on = "needs water"
      status.appendChild(document.createTextNode(" "));
      status.appendChild(el("span", "status", "LED: " + (r.led ? "on (dry)" : "off")));
    }
    box.appendChild(status);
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
