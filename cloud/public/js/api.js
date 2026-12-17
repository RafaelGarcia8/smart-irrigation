// js/api.js: shared by every page.
// api() calls our REST API with the saved token (zyBooks 8.6 fetch + 9.2 X-Auth header).

async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json" };
  const token = localStorage.getItem("token");
  if (token) headers["X-Auth"] = token;

  const response = await fetch("/api" + path, { ...options, headers });

  let body = null;
  if (response.status !== 204) {
    body = await response.json().catch(function () { return null; });  // some replies aren't JSON
  }
  if (!response.ok) {               // fetch doesn't throw on 4xx/5xx, so check here
    throw new Error(body && body.error ? body.error : "Request failed (" + response.status + ")");
  }
  return body;
}

function isLoggedIn() {
  return Boolean(localStorage.getItem("token"));
}

function logout() {
  localStorage.removeItem("token");
  localStorage.removeItem(ACTIVITY_KEY);
  location.href = "login.html";
}

// ---------- Automatic logout after inactivity ----------
// A logged-in user who does nothing for IDLE_MINUTES is logged out, so a dashboard left open
// on a shared computer can't be used by the next person. "Doing something" means a click, a key
// press, scrolling, a touch or moving the mouse; the pages' own background polling does not
// count. The time of the last action is kept in localStorage, which every tab of the site
// shares, so working in one tab keeps the others logged in and all of them log out together.
// This is separate from the token's own 24-hour expiry, which the server enforces.
const IDLE_MINUTES = 15;
const ACTIVITY_KEY = "lastActivity";      // localStorage: time of the last user action (ms)
const IDLE_TEST_KEY = "idleTestMinutes";  // sessionStorage: a shorter limit for this tab only

// The limit in minutes. Opening any page with ?idle=1 (1 to 15) shortens it for this browser
// tab, so the logout can be demonstrated without waiting a quarter of an hour. It can only
// make the limit shorter, never longer.
function idleMinutes() {
  const asked = Number(new URLSearchParams(location.search).get("idle"));
  if (Number.isInteger(asked) && asked >= 1 && asked <= IDLE_MINUTES) {
    sessionStorage.setItem(IDLE_TEST_KEY, String(asked));
  }
  const saved = Number(sessionStorage.getItem(IDLE_TEST_KEY));
  return saved >= 1 && saved <= IDLE_MINUTES ? saved : IDLE_MINUTES;
}

function noteActivity() {
  localStorage.setItem(ACTIVITY_KEY, String(Date.now()));
}

// Logs out and says why on the login page, if the last action is older than the limit
function logoutIfIdle(minutes) {
  if (!isLoggedIn()) return;
  const last = Number(localStorage.getItem(ACTIVITY_KEY));
  if (last && Date.now() - last > minutes * 60000) {
    localStorage.removeItem("token");
    localStorage.removeItem(ACTIVITY_KEY);
    location.href = "login.html?reason=idle&minutes=" + minutes;
  }
}

// Called once per page. Does nothing for a visitor who isn't logged in.
function watchIdle() {
  const minutes = idleMinutes();
  if (!isLoggedIn()) return;
  if (!localStorage.getItem(ACTIVITY_KEY)) noteActivity();   // a login from before this feature
  logoutIfIdle(minutes);                                     // for example, a laptop reopened hours later

  // Record activity at most once every 2 s; mousemove alone can fire hundreds of times a second
  let lastNoted = 0;
  function onActivity() {
    if (Date.now() - lastNoted < 2000) return;
    lastNoted = Date.now();
    noteActivity();
  }
  ["click", "keydown", "scroll", "touchstart", "pointerdown", "mousemove"].forEach(function (type) {
    window.addEventListener(type, onActivity, { passive: true, capture: true });
  });
  setInterval(function () { logoutIfIdle(minutes); }, 5000);
  // A tab that was in the background may not have run its timer; check as soon as it is shown
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) logoutIfIdle(minutes);
  });
}

// The links every page shows in its <nav>, in order. Pages only need an empty
// <nav></nav> (or the old hard-coded links): buildNav() replaces its contents, so a new
// page gets the full menu without editing every HTML file.
const NAV_LINKS = [
  { href: "dashboard.html", text: "Dashboard" },
  { href: "assistant.html", text: "Assistant" },
  { href: "references.html", text: "References" }
];

// Fills the first <nav> on the page (creating one at the top of <body> if missing) with
// the brand, the page links and the #authLink, and marks the current page's link with
// aria-current="page" so screen readers and the CSS can tell which page is open.
//
// The links go inside <div id="navLinks" class="nav-links">, next to a "Menu" button.
// On phones the CSS hides that list until the button adds the class "open" to the nav;
// from 600 px up the button is hidden and the links always show in a row (css/style.css).
function buildNav() {
  let nav = document.querySelector("nav");
  if (!nav) {
    nav = document.createElement("nav");
    document.body.prepend(nav);
  }
  nav.setAttribute("aria-label", "Main");

  // "/" and "/index.html" are both the home page
  const current = location.pathname.split("/").pop() || "index.html";

  nav.textContent = "";             // drop whatever links the HTML had

  // Brand: the project mark (drawn by the .mark rule in the CSS) and the site name
  const brand = makeLink("index.html", "Smart Ventilation", "brand");
  const mark = document.createElement("span");
  mark.className = "mark";
  mark.setAttribute("aria-hidden", "true");
  brand.prepend(mark);
  nav.appendChild(brand);

  // Menu button for phones. aria-expanded tells a screen reader whether the list is showing.
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "nav-toggle";
  toggle.textContent = "Menu";
  toggle.setAttribute("aria-expanded", "false");
  toggle.setAttribute("aria-controls", "navLinks");
  toggle.addEventListener("click", function () {
    const open = nav.classList.toggle("open");
    toggle.setAttribute("aria-expanded", String(open));
  });
  nav.appendChild(toggle);

  const list = document.createElement("div");
  list.id = "navLinks";
  list.className = "nav-links";
  nav.appendChild(list);

  const links = [...NAV_LINKS, { href: "login.html", text: "Log in", id: "authLink" }];
  for (const item of links) {
    const a = makeLink(item.href, item.text, "nav-link");
    if (item.id) a.id = item.id;
    // login and register both count as the "Log in" page
    const isCurrent = item.href === current ||
      (item.id === "authLink" && current === "register.html");
    if (isCurrent) a.setAttribute("aria-current", "page");
    list.appendChild(a);
  }
}

// Small helper: <a class="..." href="...">text</a>
function makeLink(href, text, className) {
  const a = document.createElement("a");
  a.href = href;
  a.textContent = text;
  a.className = className;
  return a;
}

// Builds the nav, then shows "Log in" or "Log out" depending on whether a token is saved
document.addEventListener("DOMContentLoaded", function () {
  buildNav();
  watchIdle();   // log out after IDLE_MINUTES without activity (only while logged in)
  const link = document.querySelector("#authLink");
  if (!link) return;
  if (isLoggedIn()) {
    link.textContent = "Log out";
    link.href = "#";
    link.removeAttribute("aria-current");
    link.addEventListener("click", function (e) {
      e.preventDefault();
      logout();
    });
  }
});
