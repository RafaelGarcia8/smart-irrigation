// js/assistant.js: chat page for the AI device assistant.
// The page only sends the question; the server (routes/assistant.js) loads the user's real station
// data and gives it to Claude. Messages are added with textContent, so an answer can never inject HTML.

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Adds one chat bubble and scrolls it into view. Returns it so "Thinking…" can be replaced.
function addMessage(who, text, meta) {
  const transcript = document.querySelector("#transcript");
  const empty = transcript.querySelector(".empty");
  if (empty) empty.remove();

  const msg = el("div", "msg " + who);
  msg.appendChild(el("p", null, text));
  if (meta) msg.appendChild(el("small", "meta", meta));
  transcript.appendChild(msg);
  msg.scrollIntoView({ block: "nearest" });
  return msg;
}

let busy = false;

async function ask(question) {
  const error = document.querySelector("#error");
  const input = document.querySelector("#question");
  question = question.trim();
  error.textContent = "";
  if (busy) return;
  if (question.length === 0) {
    error.textContent = "Type a question first.";
    return;
  }
  if (question.length > 500) {
    error.textContent = "Keep questions under 500 characters.";
    return;
  }

  // Loading state: disable the form and the examples, show a placeholder bubble
  busy = true;
  document.querySelectorAll("#askForm button, .example").forEach(function (b) { b.disabled = true; });
  addMessage("user", question);
  input.value = "";
  const pending = addMessage("bot pending", "Checking your stations…");

  try {
    const reply = await api("/assistant", { method: "POST", body: JSON.stringify({ question: question }) });
    pending.remove();
    const used = reply.devices.length ? "Data from " + reply.devices.join(", ") + " · " : "";
    addMessage("bot", reply.answer, used + "Answered by " + reply.model);
  } catch (ex) {
    pending.remove();
    if (ex.message === "Invalid JWT" || ex.message === "Missing X-Auth header") {
      logout();   // the saved token is no good; log in again
      return;
    }
    error.textContent = "The assistant couldn't answer: " + ex.message;
    input.value = question;   // let the user retry without retyping
  } finally {
    busy = false;
    document.querySelectorAll("#askForm button, .example").forEach(function (b) { b.disabled = false; });
    input.focus();
  }
}

document.addEventListener("DOMContentLoaded", function () {
  if (!isLoggedIn()) {          // the API requires a token, same as the dashboard
    location.href = "login.html";
    return;
  }
  document.querySelector("#askForm").addEventListener("submit", function (e) {
    e.preventDefault();
    ask(document.querySelector("#question").value);
  });
  document.querySelectorAll(".example").forEach(function (button) {
    button.addEventListener("click", function () { ask(button.textContent); });
  });
});
