const express = require("express");
const http = require("http");
const cors = require("cors");
const { Server } = require("socket.io");
const path = require("path");
const fs = require("fs");

const PORT = Number(process.env.PORT) || 5000;
const isProd = process.env.NODE_ENV === "production";

/** Comma-separated list, e.g. https://your-app.vercel.app */
function parseAllowedOriginsList() {
  const raw = process.env.ALLOWED_ORIGINS || "";
  const fromEnv = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (fromEnv.length) return fromEnv;
  const single = process.env.CLIENT_URL?.trim();
  return single ? [single] : [];
}

function isOriginAllowed(origin) {
  // Non-browser requests (curl, Judge0 callbacks, health checks): no Origin header
  if (!origin) return true;

  const list = parseAllowedOriginsList();
  const previews = process.env.ALLOW_VERCEL_PREVIEWS === "true";

  if (!isProd) {
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) return true;
  }

  if (previews) {
    try {
      const { hostname } = new URL(origin);
      if (hostname.endsWith(".vercel.app")) return true;
    } catch (_) {
      /* ignore */
    }
  }

  if (!list.length) {
    if (isProd) {
      console.warn(
        "[cors] ALLOWED_ORIGINS (or CLIENT_URL) is unset in production — blocking browser origins:",
        origin
      );
      return false;
    }
    return true;
  }

  return list.includes(origin);
}

function corsOriginCallback(origin, callback) {
  callback(null, isOriginAllowed(origin));
}

const app = express();
app.use(
  cors({
    origin: corsOriginCallback,
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    credentials: false
  })
);
app.use(express.json({ limit: "1mb" }));

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.post("/run", async (req, res) => {
  try {
    const { language, sourceCode, stdin } = req.body || {};

    const lang = String(language || "javascript").toLowerCase();
    const languageIdByKey = {
      javascript: 93,
      js: 93,
      python: 100,
      py: 100,
      cpp: 54,
      "c++": 54
    };

    const language_id = languageIdByKey[lang];
    if (!language_id) {
      return res.status(400).json({ ok: false, error: `Unsupported language: ${language}` });
    }

    const source_code = String(sourceCode ?? "");
    if (!source_code.trim()) {
      return res.status(400).json({ ok: false, error: "sourceCode is required" });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    const response = await fetch(
      "https://ce.judge0.com/submissions?base64_encoded=false&wait=true",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          language_id,
          source_code,
          stdin: stdin ?? ""
        }),
        signal: controller.signal
      }
    );
    clearTimeout(timeout);

    if (!response.ok) {
      const text = await response.text();
      return res.status(502).json({ ok: false, error: "Judge0 error", details: text });
    }

    const result = await response.json();
    return res.json({
      ok: true,
      status: result.status,
      stdout: result.stdout ?? "",
      stderr: result.stderr ?? "",
      compile_output: result.compile_output ?? "",
      time: result.time ?? null,
      memory: result.memory ?? null
    });
  } catch (e) {
    return res.status(500).json({ ok: false, error: e?.message || "Unknown error" });
  }
});

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: corsOriginCallback,
    methods: ["GET", "POST"],
    credentials: false
  },
  allowRequest: (req, cb) => {
    cb(null, isOriginAllowed(req.headers.origin || ""));
  },
  transports: ["websocket", "polling"]
});

// Optional: serve CRA build from this repo (tunnel / combined deploy).
const clientBuildPath = path.join(__dirname, "..", "client", "build");
const spaEnabled = process.env.SERVE_CLIENT_STATIC !== "false" && fs.existsSync(clientBuildPath);

if (spaEnabled) {
  app.use(express.static(clientBuildPath));
  app.get(/.*/, (_req, res) => {
    res.sendFile(path.join(clientBuildPath, "index.html"));
  });
} else {
  app.get("/", (_req, res) => {
    res.json({
      ok: true,
      service: "code-collab-api",
      healthPath: "/health"
    });
  });
}

io.on("connection", (socket) => {
  console.log("User connected:", socket.id);

  socket.on("join-room", (roomId, ack) => {
    socket.join(roomId);
    console.log(`Socket ${socket.id} joined room ${roomId}`);
    if (typeof ack === "function") ack({ ok: true });
  });

  socket.on("file-code-change", ({ roomId, fileId, language, code }) => {
    socket.to(roomId).emit("file-code-update", { fileId, language, code });
  });

  socket.on("code-change", ({ roomId, code }) => {
    socket.to(roomId).emit("code-update", code);
  });

  socket.on("send-message", ({ roomId, message }) => {
    socket.to(roomId).emit("receive-message", message);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT} (NODE_ENV=${process.env.NODE_ENV || "undefined"})`);
});
