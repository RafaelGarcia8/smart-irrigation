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
  location.href = "login.html";
}

// The links every page shows in its <nav>, in order. Pages only need an empty
// <nav></nav> (or the old hard-coded links): buildNav() replaces its contents, so a new
// page gets the full menu without editing every HTML file.
const NAV_LINKS = [
  { href: "index.html", text: "Home" },
  { href: "dashboard.html", text: "Dashboard" },
  { href: "assistant.html", text: "Assistant" },
  { href: "references.html", text: "References" }
];

// Fills the first <nav> on the page (creating one at the top of <body> if missing) with
// the brand, the page links and the #authLink, and marks the current page's link with
// aria-current="page" so screen readers and the CSS can tell which page is open.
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
  nav.appendChild(makeLink("index.html", "Smart Ventilation", "brand"));

  const links = [...NAV_LINKS, { href: "login.html", text: "Log in", id: "authLink" }];
  for (const item of links) {
    const a = makeLink(item.href, item.text, "nav-link");
    if (item.id) a.id = item.id;
    // login and register both count as the "Log in" page
    const isCurrent = item.href === current ||
      (item.id === "authLink" && current === "register.html");
    if (isCurrent) a.setAttribute("aria-current", "page");
    nav.appendChild(a);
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
