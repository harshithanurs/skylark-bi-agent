require("dotenv").config();
const express = require("express");
const cors = require("cors");
const path = require("path");

const { MondayClient } = require("./src/mondayClient");
const { BoardService } = require("./src/boardService");
const { BiAgent } = require("./src/agent");
const { buildLeadershipDataPack } = require("./src/leadershipSummary");

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

const PORT = process.env.PORT || 3000;

let boardService, agent, initError;
try {
  const monday = new MondayClient(process.env.MONDAY_API_TOKEN);
  boardService = new BoardService(monday, {
    workOrdersBoardName: process.env.MONDAY_WORK_ORDERS_BOARD || "Work Order",
    dealsBoardName: process.env.MONDAY_DEALS_BOARD || "Deal",
  });
  agent = new BiAgent({
    anthropicApiKey: process.env.ANTHROPIC_API_KEY,
    boardService,
    model: process.env.ANTHROPIC_MODEL || "claude-sonnet-4-6",
  });
} catch (err) {
  initError = err;
  console.error("Startup configuration error:", err.message);
}

// In-memory conversation store keyed by session id (good enough for a prototype).
const sessions = new Map();

app.get("/api/health", async (req, res) => {
  if (initError) {
    return res.status(500).json({ ok: false, error: initError.message });
  }
  try {
    const boards = await boardService.monday.listBoards();
    res.json({ ok: true, boardsVisible: boards.map((b) => b.name) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post("/api/chat", async (req, res) => {
  if (initError) {
    return res.status(500).json({ error: "Server not configured: " + initError.message });
  }
  try {
    const { sessionId = "default", message } = req.body;
    if (!message || !message.trim()) {
      return res.status(400).json({ error: "message is required" });
    }
    const history = sessions.get(sessionId) || [];
    history.push({ role: "user", content: message });

    const { reply, toolCalls } = await agent.respond(history);
    history.push({ role: "assistant", content: reply });
    sessions.set(sessionId, history);

    res.json({ reply, toolCalls });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || "Internal error" });
  }
});

app.post("/api/reset", (req, res) => {
  const { sessionId = "default" } = req.body;
  sessions.delete(sessionId);
  res.json({ ok: true });
});

// Deterministic data pack backing the "leadership update" feature (see leadershipSummary.js)
app.get("/api/leadership-data", async (req, res) => {
  if (initError) return res.status(500).json({ error: initError.message });
  try {
    const pack = await buildLeadershipDataPack(boardService);
    res.json(pack);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`Skylark BI Agent listening on port ${PORT}`);
  if (initError) console.warn("⚠️  Running with configuration error — see /api/health");
});
