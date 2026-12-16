// history.js: the "History" popup on the dashboard. It asks the API for one room's stored
// readings (GET /api/devices/:id/readings?limit=N, newest first) and draws them as line graphs:
// one for temperature and, if the room reports it, one for humidity. Each graph also shows the
// room's limit (dashed) and shades the times its fan was on. Nothing here changes any data.
// Uses api() from api.js and el() from dashboard.js.

// The ranges the popup offers. The node sends a reading about every 5 seconds, so 120 readings
// are about 10 minutes and 720 about an hour (the API returns at most 720).
const HISTORY_RANGES = [
  { text: "Last 10 minutes", limit: 120 },
  { text: "Last hour", limit: 720 },
];
const GAP_MS = 20000;   // readings further apart than this are not joined by a line
const SVG_NS = "http://www.w3.org/2000/svg";

// Creates an SVG element with the given attributes
function svgEl(tag, attrs) {
  const node = document.createElementNS(SVG_NS, tag);
  Object.keys(attrs || {}).forEach(function (k) { node.setAttribute(k, attrs[k]); });
  return node;
}

// "Nice" axis values covering lo..hi: steps of 1, 2, 5, 10, ... giving about `count` lines
function niceTicks(lo, hi, count) {
  const rough = (hi - lo) / count;
  const pow = Math.pow(10, Math.floor(Math.log10(rough)));
  const step = [1, 2, 5, 10].map(function (m) { return m * pow; }).find(function (s) { return s >= rough; });
  const ticks = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) ticks.push(Number(v.toFixed(6)));
  return ticks;
}

function clock(ts, withSeconds) {
  return new Date(ts).toLocaleTimeString([], withSeconds ? {} : { hour: "numeric", minute: "2-digit" });
}

// Draws one graph into `holder`.
//   readings  oldest first; each has ts (ms) and the fields named below
//   field     the measured value to plot ("temp" or "hum"); null values leave a gap
//   limitField  the threshold the node reported with each reading ("tempMax" or "humMax")
//   unit      text after a value, like " °C"
// Returns a function that moves the graph's marker to a reading (or hides it with null).
function drawChart(holder, readings, field, limitField, unit) {
  const W = Math.max(280, holder.clientWidth), H = 170;
  const left = 38, right = 12, top = 10, bottom = 24;
  const t0 = readings[0].ts, t1 = readings[readings.length - 1].ts;
  const x = function (ts) { return left + (t1 === t0 ? 0.5 : (ts - t0) / (t1 - t0)) * (W - left - right); };

  // The value axis covers the readings and the limit, with a little room above and below
  const values = [];
  readings.forEach(function (r) {
    if (typeof r[field] === "number") values.push(r[field]);
    if (typeof r[limitField] === "number") values.push(r[limitField]);
  });
  const svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, width: W, height: H, role: "img" });
  holder.appendChild(svg);
  if (!values.length) return function () {};
  const pad = Math.max(1, (Math.max.apply(null, values) - Math.min.apply(null, values)) * 0.15);
  const lo = Math.min.apply(null, values) - pad, hi = Math.max.apply(null, values) + pad;
  const y = function (v) { return top + (hi - v) / (hi - lo) * (H - top - bottom); };

  // Shaded bands where the fan was on (from each "on" reading to the next reading)
  for (let i = 0; i < readings.length - 1; i++) {
    const a = readings[i], b = readings[i + 1];
    if (a.fan && b.ts - a.ts <= GAP_MS) {
      svg.appendChild(svgEl("rect", { class: "h-fan", x: x(a.ts), y: top, width: Math.max(0.5, x(b.ts) - x(a.ts)), height: H - top - bottom }));
    }
  }
  // Horizontal grid lines with their values, and a few times along the bottom
  niceTicks(lo, hi, 4).forEach(function (v) {
    svg.appendChild(svgEl("line", { class: "h-grid", x1: left, x2: W - right, y1: y(v), y2: y(v) }));
    const label = svgEl("text", { class: "h-axis", x: left - 6, y: y(v) + 4, "text-anchor": "end" });
    label.textContent = v;
    svg.appendChild(label);
  });
  const stamps = t1 === t0 ? [t0] : [t0, t0 + (t1 - t0) / 2, t1];
  stamps.forEach(function (ts, i) {
    const label = svgEl("text", { class: "h-axis", x: x(ts), y: H - 6, "text-anchor": i === 0 ? "start" : i === stamps.length - 1 ? "end" : "middle" });
    label.textContent = clock(ts, false);
    svg.appendChild(label);
  });

  // Builds an SVG path through the readings' `name` values, starting a new piece after a
  // missing value or a long gap. `stepped` keeps a value flat until the next reading (limits).
  function pathOf(name, stepped) {
    let d = "", prev = null;
    readings.forEach(function (r) {
      if (typeof r[name] !== "number") { prev = null; return; }
      const joined = prev && r.ts - prev.ts <= GAP_MS;
      if (!joined) d += "M" + x(r.ts).toFixed(1) + " " + y(r[name]).toFixed(1);
      else if (stepped) d += "H" + x(r.ts).toFixed(1) + "V" + y(r[name]).toFixed(1);
      else d += "L" + x(r.ts).toFixed(1) + " " + y(r[name]).toFixed(1);
      prev = r;
    });
    return d;
  }
  svg.appendChild(svgEl("path", { class: "h-limit", d: pathOf(limitField, true) }));
  svg.appendChild(svgEl("path", { class: "h-line", d: pathOf(field, false) }));
  // Name the dashed line once, at its left end (with the limit the oldest reading reported)
  const last = readings.find(function (r) { return typeof r[limitField] === "number"; });
  if (last) {
    const label = svgEl("text", { class: "h-axis", x: left + 4, y: y(last[limitField]) - 5, "text-anchor": "start" });
    label.textContent = "limit " + last[limitField] + unit;
    svg.appendChild(label);
  }

  // The marker: a vertical line and a dot on the reading the pointer is nearest to
  const rule = svgEl("line", { class: "h-rule", y1: top, y2: H - bottom, visibility: "hidden" });
  const dot = svgEl("circle", { class: "h-dot", r: 5, visibility: "hidden" });
  svg.appendChild(rule);
  svg.appendChild(dot);
  svg.xOf = x;   // the popup uses this to turn a pointer position into a reading
  return function mark(r) {
    rule.setAttribute("visibility", r ? "visible" : "hidden");
    dot.setAttribute("visibility", r && typeof r[field] === "number" ? "visible" : "hidden");
    if (!r) return;
    rule.setAttribute("x1", x(r.ts));
    rule.setAttribute("x2", x(r.ts));
    if (typeof r[field] === "number") {
      dot.setAttribute("cx", x(r.ts));
      dot.setAttribute("cy", y(r[field]));
    }
  };
}

// One line describing a reading, shown above the graphs while pointing at them
function describe(r) {
  const parts = [clock(r.ts, true)];
  parts.push(typeof r.temp === "number" ? r.temp + " °C" : "no temperature reading");
  if ("hum" in r) parts.push(typeof r.hum === "number" ? r.hum + " %" : "no humidity reading");
  parts.push("fan " + (r.fan ? "on" : "off"));
  if (r.mode) parts.push(r.mode);
  return parts.join(" · ");
}

// Opens the popup for one room. `station` is the room as GET /api/devices returned it.
function openHistory(station, name) {
  const dialog = el("dialog", "history");
  const head = el("header", "history-head");
  head.appendChild(el("h2", null, name + " history"));
  const close = el("button", "rename", "Close");
  close.type = "button";
  close.addEventListener("click", function () { dialog.close(); });
  head.appendChild(close);
  dialog.appendChild(head);

  const ranges = el("div", "segmented history-ranges");
  const readout = el("p", "history-readout");
  const body = el("div", "history-body");
  dialog.appendChild(ranges);
  dialog.appendChild(readout);
  dialog.appendChild(body);
  dialog.addEventListener("close", function () { dialog.remove(); });   // built fresh each time
  dialog.addEventListener("click", function (e) { if (e.target === dialog) dialog.close(); });   // click outside
  document.body.appendChild(dialog);
  dialog.showModal();

  let wanted = 0;   // counts requests, so a slow earlier answer can't overwrite a newer one
  async function load(range, button) {
    Array.from(ranges.children).forEach(function (b) { b.setAttribute("aria-pressed", String(b === button)); });
    const mine = ++wanted;
    body.textContent = "";
    readout.textContent = "Loading readings…";
    let readings;
    try {
      readings = await api("/devices/" + encodeURIComponent(station.deviceId) + "/readings?limit=" + range.limit);
    } catch (ex) {
      if (mine === wanted) readout.textContent = "Couldn't load the history: " + ex.message;
      return;
    }
    if (mine !== wanted) return;
    readings = readings.filter(function (r) { return typeof r.ts === "number"; }).reverse();   // oldest first
    if (!readings.length) {
      readout.textContent = "No readings are stored for this room yet.";
      return;
    }
    const summary = readings.length + " readings, " + clock(readings[0].ts, false) + " to " +
      clock(readings[readings.length - 1].ts, false) + ". Point at a graph to see one reading.";
    readout.textContent = summary;

    const charts = [{ field: "temp", limit: "tempMax", unit: " °C", title: "Temperature (°C)" }];
    if (readings.some(function (r) { return "hum" in r; })) {
      charts.push({ field: "hum", limit: "humMax", unit: " %", title: "Humidity (%)" });
    }
    const marks = [];
    charts.forEach(function (c) {
      const figure = el("figure", "history-chart");
      figure.appendChild(el("figcaption", null, c.title));
      body.appendChild(figure);
      marks.push(drawChart(figure, readings, c.field, c.limit, c.unit));
      const svg = figure.querySelector("svg");
      svg.setAttribute("aria-label", c.title + " for " + name + ", " + summary);
      // Pointing at either graph marks the nearest reading on both and describes it above
      svg.addEventListener("pointermove", function (e) {
        const px = (e.clientX - svg.getBoundingClientRect().left);
        let best = readings[0];
        readings.forEach(function (r) { if (Math.abs(svg.xOf(r.ts) - px) < Math.abs(svg.xOf(best.ts) - px)) best = r; });
        marks.forEach(function (m) { m(best); });
        readout.textContent = describe(best);
      });
      svg.addEventListener("pointerleave", function () {
        marks.forEach(function (m) { m(null); });
        readout.textContent = summary;
      });
    });
    body.appendChild(el("p", "history-key", "Solid line: the reading. Dashed line: the room's limit at that time. Shaded: fan on. A break in the line means no reading arrived."));

    // The same data as a table, newest first, for anyone who prefers numbers
    const details = el("details", "history-table");
    details.appendChild(el("summary", null, "Show as a table"));
    const table = el("table");
    const hr = el("tr");
    ["Time", "Temperature", "Humidity", "Fan", "Mode"].forEach(function (h) { hr.appendChild(el("th", null, h)); });
    table.appendChild(hr);
    readings.slice().reverse().forEach(function (r) {
      const tr = el("tr");
      [clock(r.ts, true), typeof r.temp === "number" ? r.temp + " °C" : "none",
        typeof r.hum === "number" ? r.hum + " %" : "none", r.fan ? "on" : "off", r.mode || ""]
        .forEach(function (v) { tr.appendChild(el("td", null, v)); });
      table.appendChild(tr);
    });
    details.appendChild(table);
    body.appendChild(details);
  }

  HISTORY_RANGES.forEach(function (range, i) {
    const button = el("button", "seg", range.text);
    button.type = "button";
    button.addEventListener("click", function () { load(range, button); });
    ranges.appendChild(button);
    if (i === 0) load(range, button);
  });
}
