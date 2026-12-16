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
