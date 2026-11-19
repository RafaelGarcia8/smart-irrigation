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

// Shows "Log in" or "Log out" in the nav bar, depending on whether a token is saved
document.addEventListener("DOMContentLoaded", function () {
  const link = document.querySelector("#authLink");
  if (!link) return;
  if (isLoggedIn()) {
    link.textContent = "Log out";
    link.href = "#";
    link.addEventListener("click", function (e) {
      e.preventDefault();
      logout();
    });
  }
});
