// js/assistant.js: chat page for the AI device assistant.
// The page only sends the question; the server (routes/assistant.js) loads the user's real room
// data and gives it to Claude. Every message is built with DOM methods and textContent (never
// innerHTML), so neither a question nor an answer can inject HTML into the page.
//
// What a conversation looks like in the DOM (styled in css/assistant.css):
//   <div class="msg user">  <div class="bubble"><p>question</p></div>  </div>
//   <div class="msg bot">   <span class="mark"></span>
//                           <div class="msg-main"> <div class="bubble"><p>answer…</p></div>
//                                                  <small class="meta">Data from … · Answered by …</small> </div> </div>
//   <div class="msg bot is-error"> … the same, with the error text in the bubble … </div>
//
// The API is not streaming: POST /api/assistant returns the whole answer at once. While the request
// is in flight a "thinking" bubble with three bouncing dots is shown; when the answer arrives it is
// typed out over about a second (purely a visual effect on the finished text).

const MAX_QUESTION = 500;   // same limit as the API (routes/assistant.js)
const MAX_INPUT_PX = 160;   // the textarea grows up to this height, then scrolls
const REVEAL_MS = 1100;     // about how long typing out an answer takes, whatever its length
const TICK_MS = 20;         // time between typing steps

let busy = false;           // true while a question is waiting for its answer

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// True if the user's device asks for less motion; then answers appear at once (no typing effect).
// The CSS turns its own animations off with the same media query.
function reducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// ---------- Scrolling ----------

function scrollToEnd() {
  const transcript = document.querySelector("#transcript");
  transcript.scrollTop = transcript.scrollHeight;
}

// True if the newest message is in view (within 80 px of the end). While an answer is typed out
// we only keep following it if so, so a user who scrolled up to reread isn't dragged back down.
function nearEnd() {
  const transcript = document.querySelector("#transcript");
  return transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight < 80;
}

// ---------- Building messages ----------

// The first message replaces the welcome: the example chips move to the row above the
// composer (so they stay usable) and the rest of the welcome is removed.
function leaveEmptyState() {
  const welcome = document.querySelector("#transcript .empty");
  if (!welcome) return;
  document.querySelector("#suggestSlot").appendChild(document.querySelector(".examples"));
  welcome.remove();
}

// Adds one message row and scrolls to it. `who` is "user", "bot" or "bot is-error".
// Returns { row, main, bubble } so the caller can fill the bubble, add a caption, or remove the row.
function addMessage(who, speaker) {
  leaveEmptyState();
  const row = el("div", "msg " + who);
  const bubble = el("div", "bubble");
  // Who is speaking, for screen readers (sighted users see it from the side and colour)
  bubble.appendChild(el("span", "visually-hidden", speaker + ": "));

  let main = row;
  if (who !== "user") {
    // Assistant messages get the project mark beside them and a column for bubble + caption
    const mark = el("span", "mark");
    mark.setAttribute("aria-hidden", "true");
    row.appendChild(mark);
    main = el("div", "msg-main");
    row.appendChild(main);
  }
  main.appendChild(bubble);

  document.querySelector("#transcript").appendChild(row);
  scrollToEnd();
  return { row: row, main: main, bubble: bubble };
}

// Splits text into paragraphs at blank lines. Each becomes its own <p>; single line breaks
// inside a paragraph are kept by the CSS (white-space: pre-wrap).
function paragraphs(text) {
  const parts = String(text).split(/\n\s*\n/).map(function (part) { return part.trim(); });
  const filled = parts.filter(function (part) { return part.length > 0; });
  return filled.length ? filled : [""];
}

// The "thinking" bubble shown while the request is in flight
function addThinking() {
  const msg = addMessage("bot", "Assistant");
  msg.bubble.classList.add("thinking");
  msg.bubble.appendChild(el("span", null, "Checking your rooms…"));
  const dots = el("span", "dots");
  dots.setAttribute("aria-hidden", "true");
  for (let i = 0; i < 3; i++) dots.appendChild(el("span"));
  msg.bubble.appendChild(dots);
  return msg;
}

// Puts the finished answer text into a bubble, typing it out a few characters at a time.
// `done` runs once all of it is showing. Under reduced motion (or if the tab is in the
// background, where timers are slowed down) the whole text is shown at once instead.
function revealText(bubble, text, done) {
  const parts = paragraphs(text);
  const transcript = document.querySelector("#transcript");

  function showAllNow(from) {
    for (let i = from; i < parts.length; i++) bubble.appendChild(el("p", null, parts[i]));
    scrollToEnd();
    done();
  }
  if (reducedMotion()) {
    showAllNow(0);
    return;
  }

  // Characters added per step, chosen so any answer takes about REVEAL_MS in total
  const total = parts.reduce(function (sum, part) { return sum + part.length; }, 0);
  const step = Math.max(2, Math.ceil(total * TICK_MS / REVEAL_MS));

  let index = 0;                 // which paragraph is being typed
  let shown = 0;                 // how many of its characters are showing
  let p = el("p");
  bubble.appendChild(p);
  bubble.classList.add("revealing");          // the CSS shows a blinking caret while this is set
  transcript.setAttribute("aria-busy", "true"); // screen readers wait and read the finished answer once

  function finish() {
    clearInterval(timer);
    bubble.classList.remove("revealing");
    transcript.removeAttribute("aria-busy");
    done();
  }

  const timer = setInterval(function () {
    const follow = nearEnd();
    if (document.hidden) {       // tab in the background: stop animating, show the rest
      p.textContent = parts[index];
      for (let i = index + 1; i < parts.length; i++) bubble.appendChild(el("p", null, parts[i]));
      finish();
      return;
    }
    shown = Math.min(parts[index].length, shown + step);
    p.textContent = parts[index].slice(0, shown);
    if (shown === parts[index].length) {       // this paragraph is complete
      index++;
      shown = 0;
      if (index === parts.length) {
        finish();
      } else {
        p = el("p");
        bubble.appendChild(p);
      }
    }
    if (follow) scrollToEnd();
  }, TICK_MS);
}

// An error bubble: clearly different from an answer (red outline, set in the CSS).
// For a rejected login it also offers a button that logs out and opens the log-in page.
function addError(text, offerLogin) {
  const msg = addMessage("bot is-error", "Error");
  msg.bubble.appendChild(el("p", null, text));
  if (offerLogin) {
    const again = el("button", null, "Log in again");
    again.type = "button";
    again.addEventListener("click", logout);   // logout() (js/api.js) clears the token and opens login.html
    msg.bubble.appendChild(again);
  }
  scrollToEnd();
}

// ---------- Composer ----------

// Grow the textarea to fit what's typed (up to MAX_INPUT_PX): reset the height, then
// set it to the height of the content.
function fitInput() {
  const input = document.querySelector("#question");
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, MAX_INPUT_PX) + "px";
}

// Loading state: the send button and the example chips are disabled while a question is waiting
function setBusy(isBusy) {
  busy = isBusy;
  document.querySelectorAll("#askForm button, .example").forEach(function (b) { b.disabled = isBusy; });
}

// ---------- Asking ----------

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
  if (question.length > MAX_QUESTION) {
    error.textContent = "Keep questions under " + MAX_QUESTION + " characters.";
    return;
  }

  setBusy(true);
  const mine = addMessage("user", "You");
  mine.bubble.appendChild(el("p", null, question));
  input.value = "";
  fitInput();
  const thinking = addThinking();

  try {
    const reply = await api("/assistant", { method: "POST", body: JSON.stringify({ question: question }) });
    thinking.row.remove();
    const answer = addMessage("bot", "Assistant");
    // The caption (which nodes the data came from, which model answered) appears once the text is all there
    const used = reply.devices.length ? "Data from " + reply.devices.join(", ") + " · " : "";
    revealText(answer.bubble, reply.answer, function () {
      const follow = nearEnd();
      answer.main.appendChild(el("small", "meta", used + "Answered by " + reply.model));
      if (follow) scrollToEnd();
    });
  } catch (ex) {
    thinking.row.remove();
    input.value = question;   // let the user retry without retyping
    fitInput();
    if (ex.message === "Invalid JWT" || ex.message === "Missing X-Auth header") {
      // 401: the saved token is missing or no good. Say so and offer the way back in.
      addError("You're not logged in any more (" + ex.message + "). Log in again to ask about your rooms.", true);
    } else if (ex instanceof TypeError) {
      // fetch() throws a TypeError when the request never reached the server (offline, DNS, …)
      addError("The assistant couldn't answer: the server couldn't be reached. Check your connection and try again.", false);
    } else {
      // Anything else carries the API's own message, e.g. 503 "The assistant is not configured"
      addError("The assistant couldn't answer: " + ex.message, false);
    }
  } finally {
    setBusy(false);
    input.focus();
  }
}

document.addEventListener("DOMContentLoaded", function () {
  if (!isLoggedIn()) {          // the API requires a token, same as the dashboard
    location.href = "login.html";
    return;
  }
  const input = document.querySelector("#question");

  document.querySelector("#askForm").addEventListener("submit", function (e) {
    e.preventDefault();
    ask(input.value);
  });

  // Enter sends; Shift+Enter makes a new line (the textarea's normal behaviour).
  // isComposing is true while an input method (e.g. for Japanese) is still choosing characters;
  // Enter then confirms the character and must not send.
  input.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      ask(input.value);
    }
  });
  input.addEventListener("input", fitInput);

  // Clicking an example chip asks that question
  document.querySelectorAll(".example").forEach(function (button) {
    button.addEventListener("click", function () { ask(button.textContent); });
  });
});
