const thread = document.getElementById("thread");
const input = document.getElementById("input");
const sendBtn = document.getElementById("send");
const statusDot = document.querySelector("#status .dot");
const statusText = document.getElementById("status-text");

const sessionId = "web-" + Math.random().toString(36).slice(2);

async function checkHealth() {
  try {
    const res = await fetch("/api/health");
    const data = await res.json();
    if (data.ok) {
      statusDot.classList.add("ok");
      statusText.textContent = `connected · boards: ${data.boardsVisible.join(", ")}`;
    } else {
      statusDot.classList.add("err");
      statusText.textContent = "config error — see console";
      console.error(data.error);
    }
  } catch (e) {
    statusDot.classList.add("err");
    statusText.textContent = "backend unreachable";
  }
}
checkHealth();

function addMessage(role, text) {
  const wrap = document.createElement("div");
  wrap.className = `msg ${role}`;
  const who = document.createElement("div");
  who.className = "who";
  who.textContent = role === "user" ? "You" : "Agent";
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.textContent = text;
  wrap.appendChild(who);
  wrap.appendChild(bubble);
  thread.appendChild(wrap);
  window.scrollTo(0, document.body.scrollHeight);
  return bubble;
}

function addThinking() {
  const wrap = document.createElement("div");
  wrap.className = "msg agent";
  wrap.id = "thinking-row";
  wrap.innerHTML = `<div class="who">Agent</div><div class="bubble"><div class="thinking"><span></span><span></span><span></span></div></div>`;
  thread.appendChild(wrap);
  window.scrollTo(0, document.body.scrollHeight);
}
function removeThinking() {
  document.getElementById("thinking-row")?.remove();
}

function addToolLog(bubble, toolCalls) {
  if (!toolCalls || !toolCalls.length) return;
  const details = document.createElement("details");
  details.className = "toolrow";
  const summary = document.createElement("summary");
  summary.textContent = `Queried monday.com — ${toolCalls.map((t) => t.tool).join(", ")}`;
  details.appendChild(summary);
  const pre = document.createElement("pre");
  pre.textContent = JSON.stringify(toolCalls, null, 2);
  details.appendChild(pre);
  bubble.parentElement.appendChild(details);
}

async function send(message) {
  if (!message.trim()) return;
  addMessage("user", message);
  input.value = "";
  sendBtn.disabled = true;
  addThinking();

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, message }),
    });
    const data = await res.json();
    removeThinking();
    if (!res.ok) {
      addMessage("agent", "⚠ " + (data.error || "Something went wrong."));
      return;
    }
    const bubble = addMessage("agent", data.reply);
    addToolLog(bubble, data.toolCalls);
  } catch (e) {
    removeThinking();
    addMessage("agent", "⚠ Couldn't reach the server: " + e.message);
  } finally {
    sendBtn.disabled = false;
  }
}

sendBtn.addEventListener("click", () => send(input.value));
input.addEventListener("keydown", (e) => {
  if (e.key === "Enter") send(input.value);
});
document.querySelectorAll(".chip").forEach((chip) => {
  chip.addEventListener("click", () => send(chip.dataset.q));
});
