// js/login.js: logs in, saves the token in localStorage (zyBooks 9.1–9.2), then opens the dashboard.
// Around that it gives the form its feedback: a message under an empty field, a banner when the
// server rejects the login, a Show/Hide button and a Caps Lock warning for the password, a busy
// button while the request runs, and a notice after an automatic logout.
document.addEventListener("DOMContentLoaded", function () {
  const form = document.querySelector("#loginForm");
  const username = document.querySelector("#username");
  const password = document.querySelector("#password");
  const error = document.querySelector("#error");
  const button = document.querySelector("#loginBtn");
  const toggle = document.querySelector("#togglePassword");
  const caps = document.querySelector("#capsWarning");
  const idleNotice = document.querySelector("#idleNotice");

  // Show or hide a message element; an empty message hides it
  function say(element, message) {
    element.textContent = message;
    element.hidden = !message;
  }
  // Mark a field as wrong (or clear it) and put the message under it
  function fieldError(input, message) {
    say(document.querySelector("#" + input.id + "Error"), message);
    input.setAttribute("aria-invalid", String(Boolean(message)));
  }

  // The automatic-logout time, from api.js (shorter if this tab was opened with ?idle=N)
  const limit = idleMinutes();
  document.querySelector("#idleMinutes").textContent = limit + (limit === 1 ? " minute" : " minutes");

  // After an automatic logout, api.js sends the user here with ?reason=idle&minutes=N
  const query = new URLSearchParams(location.search);
  if (query.get("reason") === "idle") {
    const minutes = Number(query.get("minutes")) || IDLE_MINUTES;
    say(idleNotice, "You were logged out after " + minutes + " minute" + (minutes === 1 ? "" : "s") +
      " of inactivity. Log in again to continue.");
  }

  // Show / Hide: switches the field between hidden dots and readable text
  toggle.addEventListener("click", function () {
    const show = password.type === "password";
    password.type = show ? "text" : "password";
    toggle.textContent = show ? "Hide" : "Show";
    toggle.setAttribute("aria-pressed", String(show));
    password.focus();
  });

  // Caps Lock warning: getModifierState is only available on keyboard and mouse events
  function checkCaps(e) {
    if (e.getModifierState) caps.hidden = !e.getModifierState("CapsLock");
  }
  password.addEventListener("keydown", checkCaps);
  password.addEventListener("keyup", checkCaps);
  password.addEventListener("blur", function () { caps.hidden = true; });

  // Typing in a field clears its own message
  [username, password].forEach(function (input) {
    input.addEventListener("input", function () { fieldError(input, ""); });
  });

  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    say(error, "");
    say(idleNotice, "");

    // Check both fields here so each message appears under its own field
    const name = username.value.trim();
    fieldError(username, name ? "" : "Enter your username.");
    fieldError(password, password.value ? "" : "Enter your password.");
    if (!name || !password.value) {
      (name ? password : username).focus();
      return;
    }

    button.disabled = true;
    button.textContent = "Signing in…";
    try {
      const data = await api("/auth", {
        method: "POST",
        body: JSON.stringify({ username: name, password: password.value }),
      });
      localStorage.setItem("token", data.token);
      noteActivity();   // start the inactivity timer from this login (api.js)
      location.href = "dashboard.html";
    } catch (ex) {
      // The server gives one answer for a wrong username or a wrong password, on purpose
      say(error, ex.message === "Wrong username or password"
        ? "That username and password don't match an account. Check both and try again."
        : "Couldn't log in: " + ex.message);
      button.disabled = false;
      button.textContent = "Log in";
      password.select();
    }
  });
});
