// js/login.js: logs in, saves the token in localStorage (zyBooks 9.1–9.2), then opens the dashboard
document.addEventListener("DOMContentLoaded", function () {
  const form = document.querySelector("#loginForm");
  const error = document.querySelector("#error");
  const button = document.querySelector("#loginBtn");

  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    error.textContent = "";
    button.disabled = true;
    try {
      const data = await api("/auth", {
        method: "POST",
        body: JSON.stringify({
          username: document.querySelector("#username").value.trim(),
          password: document.querySelector("#password").value,
        }),
      });
      localStorage.setItem("token", data.token);
      location.href = "dashboard.html";
    } catch (ex) {
      error.textContent = ex.message === "Bad username" || ex.message === "Bad password"
        ? "That username and password don't match an account."
        : "Couldn't log in: " + ex.message;
      button.disabled = false;
    }
  });
});
