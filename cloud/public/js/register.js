// js/register.js: HTML5 checks first, then a JavaScript check HTML can't do (matching passwords),
// then POST /api/users (zyBooks 4.12 form validation)
document.addEventListener("DOMContentLoaded", function () {
  const form = document.querySelector("#registerForm");
  const error = document.querySelector("#error");
  const button = document.querySelector("#registerBtn");

  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    error.textContent = "";

    if (!form.checkValidity()) {
      error.textContent = "Username: 3–30 letters, numbers or _. Password: at least 8 characters.";
      return;
    }
    if (form.password.value !== form.confirm.value) {
      error.textContent = "The two passwords don't match.";
      return;
    }

    button.disabled = true;
    try {
      await api("/users", {
        method: "POST",
        body: JSON.stringify({ username: form.username.value.trim(), password: form.password.value }),
      });
      location.href = "login.html";
    } catch (ex) {
      error.textContent = ex.message;
      button.disabled = false;
    }
  });
});
