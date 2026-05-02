import React, { useEffect, useMemo, useRef, useState } from "react";
import io from "socket.io-client";
import Editor from "@monaco-editor/react";

// Dev: direct to local API. Production: set REACT_APP_API_BASE on Vercel to your Render URL (no trailing slash).
const API_BASE_RAW = (process.env.REACT_APP_API_BASE || "").trim().replace(/\/+$/, "");
const API_BASE =
  API_BASE_RAW || (process.env.NODE_ENV === "development" ? "http://127.0.0.1:5000" : "");
const missingProductionApi =
  process.env.NODE_ENV === "production" && !API_BASE_RAW;

function CodeEditor() {
  const initialRoomFromUrl = useMemo(() => {
    const path = window.location.pathname || "/";
    const match = path.match(/^\/room\/([^/]+)\/?$/i);
    if (!match) return "";
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return match[1];
    }
  }, []);

  const [username, setUsername] = useState("");
  const [joined, setJoined] = useState(false);
  const [roomId, setRoomId] = useState("");
  const [roomInput, setRoomInput] = useState("");

  const [files, setFiles] = useState(() => [
    {
      id: "main",
      name: "main.js",
      codes: { javascript: "// Start coding...\n", python: "# Start coding...\n", cpp: "// Start coding...\n" }
    }
  ]);
  const [activeFileId, setActiveFileId] = useState("main");
  const [message, setMessage] = useState("");
  const [chat, setChat] = useState([]);
  const [language, setLanguage] = useState("javascript");
  const [stdin, setStdin] = useState("");
  const [runOutput, setRunOutput] = useState("");
  const [runMeta, setRunMeta] = useState(null);
  const [isRunning, setIsRunning] = useState(false);
  const [runError, setRunError] = useState("");
  const [socketStatus, setSocketStatus] = useState("connecting");
  // Room join state matters because we only emit code/chat when joined.
  const [roomStatus, setRoomStatus] = useState("not-joined"); // not-joined | joining | joined | error
  const [theme, setTheme] = useState(() => localStorage.getItem("cc_theme") || "dark");
  const chatEndRef = useRef(null);
  const filePickerRef = useRef(null);

  const activeFile = useMemo(
    () => files.find((f) => f.id === activeFileId) || files[0],
    [activeFileId, files]
  );
  const currentCode = activeFile?.codes?.[language] ?? "";

  const socket = useMemo(
    () =>
      io(missingProductionApi ? "http://localhost" : API_BASE || undefined, {
        transports: ["websocket", "polling"],
        path: "/socket.io/",
        autoConnect: !missingProductionApi
      }),
    []
  );

  useEffect(() => {
    const onConnect = () => setSocketStatus("connected");
    const onDisconnect = () => setSocketStatus("disconnected");
    const onConnectError = () => setSocketStatus("error");

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onConnectError);

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("connect_error", onConnectError);
      socket.disconnect();
    };
  }, [socket]);

  // Load/save file system per room (and keep code separate per language per file).
  useEffect(() => {
    if (!roomId) return;
    const key = `cc_fs:${roomId}`;
    const raw = localStorage.getItem(key);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.files) && parsed.files.length) {
        setFiles(parsed.files);
        if (parsed.activeFileId) setActiveFileId(parsed.activeFileId);
      }
    } catch {
      // ignore corrupt storage
    }
  }, [roomId]);

  useEffect(() => {
    if (!roomId) return;
    const key = `cc_fs:${roomId}`;
    localStorage.setItem(key, JSON.stringify({ files, activeFileId }));
  }, [activeFileId, files, roomId]);

  useEffect(() => {
    if (!joined || !roomId) return;
    if (!socket.connected) {
      setRoomStatus("joining");
      return;
    }

    setRoomStatus("joining");

    socket.emit("join-room", roomId, (ack) => {
      if (ack?.ok) setRoomStatus("joined");
      else setRoomStatus("error");
    });

    const onFileCodeUpdate = ({ fileId, language: lang, code }) => {
      setFiles((prev) =>
        prev.map((f) => {
          if (f.id !== fileId) return f;
          const nextCodes = { ...(f.codes || {}) };
          nextCodes[lang] = code ?? "";
          return { ...f, codes: nextCodes };
        })
      );
    };

    const onCodeUpdate = (newCode) => {
      // Backward compatibility: apply to active file/current language
      const next = newCode ?? "";
      setFiles((prev) =>
        prev.map((f) => {
          if (f.id !== activeFileId) return f;
          const nextCodes = { ...(f.codes || {}) };
          nextCodes[language] = next;
          return { ...f, codes: nextCodes };
        })
      );
    };

    const onReceiveMessage = (msg) => {
      setChat((prev) => [...prev, msg]);
    };

    socket.on("file-code-update", onFileCodeUpdate);
    socket.on("code-update", onCodeUpdate);
    socket.on("receive-message", onReceiveMessage);

    return () => {
      socket.off("file-code-update", onFileCodeUpdate);
      socket.off("code-update", onCodeUpdate);
      socket.off("receive-message", onReceiveMessage);
    };
  }, [activeFileId, joined, language, roomId, socket, socketStatus]);

  useEffect(() => {
    const isDark = theme === "dark";
    document.documentElement.classList.toggle("dark", isDark);
    localStorage.setItem("cc_theme", theme);
  }, [theme]);

  useEffect(() => {
    if (!joined) return;
    if (roomId) return;
    if (!initialRoomFromUrl) return;
    setRoomId(initialRoomFromUrl);
  }, [initialRoomFromUrl, joined, roomId]);

  useEffect(() => {
    if (!roomId) return;
    const nextPath = `/room/${encodeURIComponent(roomId)}`;
    if (window.location.pathname !== nextPath) window.history.replaceState(null, "", nextPath);
  }, [roomId]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chat.length]);

  if (missingProductionApi) {
    return (
      <div className="min-h-full bg-slate-50 p-8 text-slate-900 dark:bg-slate-950 dark:text-slate-50">
        <div className="mx-auto max-w-lg rounded-xl border border-amber-200 bg-amber-50 p-6 text-amber-950 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-100">
          <h1 className="text-lg font-semibold">Missing API URL</h1>
          <p className="mt-2 text-sm leading-relaxed">
            Set <code className="rounded bg-amber-100 px-1 dark:bg-amber-900/60">REACT_APP_API_BASE</code> in
            Vercel to your Render backend origin (e.g.{" "}
            <code className="rounded bg-amber-100 px-1 dark:bg-amber-900/60">https://your-api.onrender.com</code>
            ), then redeploy the frontend. No trailing slash.
          </p>
        </div>
      </div>
    );
  }

  // 🔹 Username screen
  if (!joined) {
    return (
      <div className="min-h-full bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-50">
        <div className="pointer-events-none fixed inset-0" aria-hidden="true">
          <div className="absolute inset-0 bg-[radial-gradient(900px_circle_at_20%_10%,rgba(59,130,246,0.18),transparent_60%),radial-gradient(900px_circle_at_80%_20%,rgba(168,85,247,0.16),transparent_55%),radial-gradient(900px_circle_at_50%_90%,rgba(34,211,238,0.12),transparent_55%)]" />
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-white/60 to-white dark:via-slate-950/50 dark:to-slate-950" />
        </div>

        <div className="relative mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center px-4 py-10">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                Code Collab
              </div>
              <h1 className="mt-2 text-3xl font-semibold leading-tight">Enter your name</h1>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                Join a room to start collaborating on code and chat.
              </p>
            </div>

            <button
              className="rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-sm font-medium text-slate-700 shadow-sm backdrop-blur hover:bg-white dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:bg-slate-900"
              onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
              type="button"
              aria-label="Toggle theme"
              title="Toggle theme"
            >
              {theme === "dark" ? "Dark" : "Light"}
            </button>
          </div>

          <div className="mt-8 rounded-2xl border border-slate-200 bg-white/80 p-5 shadow-sm backdrop-blur dark:border-slate-800 dark:bg-slate-900/60">
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
              Username
            </label>
            <input
              className="mt-2 w-full rounded-xl border border-slate-200 bg-white/90 px-4 py-3 text-base outline-none backdrop-blur ring-blue-500 focus:ring-2 dark:border-slate-800 dark:bg-slate-950/70"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. Vaibhav"
            />
            <button
              className="mt-4 w-full rounded-xl bg-blue-600 px-4 py-3 text-base font-semibold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-blue-700 active:translate-y-0 active:bg-blue-800"
              onClick={() => {
                const u = username.trim();
                if (!u) return;
                setUsername(u);
                setJoined(true);
              }}
              type="button"
            >
              Continue
            </button>

            <div className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              Tip: choose a unique name so your friends can identify you in chat.
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 🔹 Room screen
  if (!roomId) {
    return (
      <div className="min-h-full bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-50">
        <div className="pointer-events-none fixed inset-0" aria-hidden="true">
          <div className="absolute inset-0 bg-[radial-gradient(900px_circle_at_20%_10%,rgba(59,130,246,0.18),transparent_60%),radial-gradient(900px_circle_at_80%_20%,rgba(168,85,247,0.16),transparent_55%),radial-gradient(900px_circle_at_50%_90%,rgba(34,211,238,0.12),transparent_55%)]" />
          <div className="absolute inset-0 bg-gradient-to-b from-transparent via-white/60 to-white dark:via-slate-950/50 dark:to-slate-950" />
        </div>

        <div className="relative mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center px-4 py-10">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                Welcome, {username}
              </div>
              <h1 className="mt-2 text-3xl font-semibold leading-tight">Join a room</h1>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                Create or enter an ID. Share the link with your friend.
              </p>
            </div>

            <button
              className="rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-sm font-medium text-slate-700 shadow-sm backdrop-blur hover:bg-white dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:bg-slate-900"
              onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
              type="button"
              aria-label="Toggle theme"
              title="Toggle theme"
            >
              {theme === "dark" ? "Dark" : "Light"}
            </button>
          </div>

          <div className="mt-8 grid gap-4 md:grid-cols-3">
            <div className="md:col-span-2 rounded-2xl border border-slate-200 bg-white/80 p-5 shadow-sm backdrop-blur dark:border-slate-800 dark:bg-slate-900/60">
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                Room ID
              </label>
              <input
                className="mt-2 w-full rounded-xl border border-slate-200 bg-white/90 px-4 py-3 text-base outline-none backdrop-blur ring-blue-500 focus:ring-2 dark:border-slate-800 dark:bg-slate-950/70"
                value={roomInput}
                onChange={(e) => setRoomInput(e.target.value)}
                placeholder="e.g. abc123"
              />
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button
                  className="rounded-xl bg-blue-600 px-4 py-3 text-base font-semibold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-blue-700 active:translate-y-0 active:bg-blue-800"
                  onClick={() => {
                    const r = roomInput.trim();
                    if (!r) return;
                    setRoomId(r);
                  }}
                  type="button"
                >
                  Join room
                </button>
                <button
                  className="rounded-xl border border-slate-200 bg-white/80 px-4 py-3 text-base font-semibold text-slate-800 shadow-sm backdrop-blur transition hover:-translate-y-0.5 hover:bg-white active:translate-y-0 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-100 dark:hover:bg-slate-950"
                  onClick={() => {
                    const id = Math.random().toString(36).slice(2, 8);
                    setRoomInput(id);
                    setRoomId(id);
                  }}
                  type="button"
                >
                  New room
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white/80 p-5 shadow-sm backdrop-blur dark:border-slate-800 dark:bg-slate-900/60">
              <div className="text-sm font-semibold">Status</div>
              <div className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                Socket: <span className="font-semibold">{socketStatus}</span>
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Start the backend on port 5000 for sync.
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const handleChange = (value) => {
    const next = value ?? "";
    const fileId = activeFileId;
    const lang = language;

    setFiles((prev) =>
      prev.map((f) => {
        if (f.id !== fileId) return f;
        const nextCodes = { ...(f.codes || {}) };
        nextCodes[lang] = next;
        return { ...f, codes: nextCodes };
      })
    );

    if (socket.connected && roomStatus === "joined") {
      socket.emit("file-code-change", { roomId, fileId, language: lang, code: next });
    }
  };

  // 🔹 Send chat
  const sendMessage = () => {
    if (!message.trim()) return;
    if (!socket.connected || roomStatus !== "joined") return;

    socket.emit("send-message", {
      roomId,
      message: username + ": " + message
    });

    setChat((prev) => [...prev, "Me: " + message]);
    setMessage("");
  };

  const runCode = async () => {
    setIsRunning(true);
    setRunError("");
    setRunMeta(null);
    setRunOutput("");
    try {
      const resp = await fetch(`${API_BASE || ""}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          language,
          sourceCode: currentCode,
          stdin
        })
      });

      const data = await resp.json().catch(() => null);
      if (!resp.ok || !data?.ok) {
        const msg = data?.error || `Run failed (HTTP ${resp.status})`;
        setRunError(msg);
        setRunOutput(data?.details ? String(data.details) : "");
        return;
      }

      const out = String(data.stdout || "");
      const err = String(data.stderr || "");
      const comp = String(data.compile_output || "");
      setRunMeta({ status: data.status, time: data.time, memory: data.memory });
      setRunOutput([comp && `== Compile Output ==\n${comp}`, err && `== Stderr ==\n${err}`, out]
        .filter(Boolean)
        .join("\n\n") || "(no output)");
    } catch (e) {
      setRunError(e?.message || "Run failed");
    } finally {
      setIsRunning(false);
    }
  };

  const createNewFile = () => {
    const base =
      language === "python" ? "main.py" : language === "cpp" ? "main.cpp" : "main.js";
    const ext = base.split(".").pop();
    const nextId = `f_${Math.random().toString(36).slice(2, 9)}`;
    const nextName = `new_${files.length + 1}.${ext}`;
    const starter =
      language === "python"
        ? "# New file\nprint('Hello')\n"
        : language === "cpp"
          ? "#include <bits/stdc++.h>\nusing namespace std;\n\nint main(){\n  cout << \"Hello\";\n  return 0;\n}\n"
          : "// New file\nconsole.log('Hello');\n";
    setFiles((prev) => [
      ...prev,
      { id: nextId, name: nextName, codes: { javascript: "", python: "", cpp: "", [language]: starter } }
    ]);
    setActiveFileId(nextId);
  };

  const importFromPc = async (file) => {
    if (!file) return;
    const text = await file.text();
    const nextId = `imp_${Math.random().toString(36).slice(2, 9)}`;
    const name = file.name || "imported.txt";
    setFiles((prev) => [
      ...prev,
      { id: nextId, name, codes: { javascript: "", python: "", cpp: "", [language]: text } }
    ]);
    setActiveFileId(nextId);
  };

  return (
    <div className="min-h-full bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-50">
      <div
        className="pointer-events-none fixed inset-0 opacity-100 dark:opacity-100"
        aria-hidden="true"
      >
        <div className="absolute inset-0 bg-[radial-gradient(800px_circle_at_20%_10%,rgba(59,130,246,0.18),transparent_60%),radial-gradient(900px_circle_at_80%_20%,rgba(168,85,247,0.16),transparent_55%),radial-gradient(900px_circle_at_50%_90%,rgba(34,211,238,0.12),transparent_55%)]" />
        <div className="absolute inset-0 bg-gradient-to-b from-transparent via-white/60 to-white dark:via-slate-950/50 dark:to-slate-950" />
      </div>

      <div className="relative mx-auto w-full max-w-7xl px-4 py-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <div className="text-xs font-semibold uppercase tracking-widest text-slate-500 dark:text-slate-400">
                Code Collab
              </div>
              <span className="rounded-full border border-slate-200 bg-white/70 px-2 py-0.5 text-[11px] font-semibold text-slate-700 backdrop-blur dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-200">
                Room {roomId}
              </span>
            </div>
            <div className="mt-1 text-lg font-semibold">
              {username}
              <span className="ml-2 text-sm font-normal text-slate-500 dark:text-slate-400">
                · {language}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="rounded-full border border-slate-200 bg-white/70 px-2 py-1 font-medium text-slate-700 backdrop-blur dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-200">
                Socket: <span className="font-semibold">{socketStatus}</span>
              </span>
              <span className="rounded-full border border-slate-200 bg-white/70 px-2 py-1 font-medium text-slate-700 backdrop-blur dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-200">
                Room: <span className="font-semibold">{roomStatus}</span>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              className="rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-sm font-medium text-slate-700 shadow-sm backdrop-blur hover:bg-white dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:bg-slate-900"
              onClick={async () => {
                const link = `${window.location.origin}/room/${encodeURIComponent(roomId)}`;
                await navigator.clipboard.writeText(link);
              }}
              type="button"
              title="Copy room link"
            >
              Copy room link
            </button>

            <select
              className="rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-sm font-medium text-slate-700 shadow-sm outline-none backdrop-blur transition focus:ring-2 focus:ring-blue-500 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-200"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
            >
              <option value="javascript">JavaScript</option>
              <option value="python">Python</option>
              <option value="cpp">C++</option>
            </select>

            <button
              className="rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-sm font-medium text-slate-700 shadow-sm backdrop-blur hover:bg-white dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:bg-slate-900"
              onClick={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
              type="button"
              aria-label="Toggle theme"
              title="Toggle theme"
            >
              {theme === "dark" ? "Dark" : "Light"}
            </button>
          </div>
        </div>

        <div className="mt-5 grid gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2 overflow-hidden rounded-2xl border border-slate-200 bg-white/80 shadow-sm backdrop-blur dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <div className="text-sm font-semibold">Editor</div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Auto-saved for this room
                </div>
                <input
                  ref={filePickerRef}
                  className="hidden"
                  type="file"
                  onChange={(e) => importFromPc(e.target.files?.[0])}
                />
                <button
                  className="rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-xs font-semibold text-slate-800 shadow-sm backdrop-blur hover:bg-white dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-100 dark:hover:bg-slate-900"
                  onClick={createNewFile}
                  type="button"
                >
                  New file
                </button>
                <button
                  className="rounded-xl border border-slate-200 bg-white/80 px-3 py-2 text-xs font-semibold text-slate-800 shadow-sm backdrop-blur hover:bg-white dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-100 dark:hover:bg-slate-900"
                  onClick={() => filePickerRef.current?.click()}
                  type="button"
                >
                  Import
                </button>
                <button
                  className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-emerald-700 active:translate-y-0 active:bg-emerald-800 disabled:opacity-50 disabled:hover:translate-y-0"
                  onClick={runCode}
                  disabled={isRunning}
                  type="button"
                  title="Run code"
                >
                  {isRunning ? "Running..." : "Run"}
                </button>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2 text-xs dark:border-slate-800">
              {files.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setActiveFileId(f.id)}
                  className={[
                    "max-w-[220px] truncate rounded-full border px-3 py-1 font-semibold transition",
                    f.id === activeFileId
                      ? "border-blue-300 bg-blue-600 text-white dark:border-blue-900/60"
                      : "border-slate-200 bg-white/70 text-slate-700 hover:bg-white dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-200 dark:hover:bg-slate-900"
                  ].join(" ")}
                  title={f.name}
                >
                  {f.name}
                </button>
              ))}
            </div>
            <div className="p-2">
              <Editor
                height="520px"
                theme={theme === "dark" ? "vs-dark" : "light"}
                language={language}
                value={currentCode}
                onChange={handleChange}
              />
            </div>

            <div className="border-t border-slate-200 p-3 dark:border-slate-800">
              <div className="grid gap-3 md:grid-cols-3">
                <div className="md:col-span-1">
                  <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Stdin (optional)
                  </label>
                  <textarea
                    className="mt-2 h-28 w-full resize-none rounded-xl border border-slate-200 bg-white/90 px-3 py-2 text-sm outline-none backdrop-blur ring-blue-500 focus:ring-2 dark:border-slate-800 dark:bg-slate-950/70"
                    value={stdin}
                    onChange={(e) => setStdin(e.target.value)}
                    placeholder="Input for your program..."
                  />
                </div>
                <div className="md:col-span-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Output
                    </label>
                    {runMeta?.status ? (
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {runMeta.status?.description || runMeta.status?.id || ""}{" "}
                        {runMeta.time != null ? `· ${runMeta.time}s` : ""}{" "}
                        {runMeta.memory != null ? `· ${runMeta.memory}KB` : ""}
                      </div>
                    ) : null}
                  </div>
                  {runError ? (
                    <div className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-200">
                      {runError}
                    </div>
                  ) : null}
                  <pre className="mt-2 h-28 overflow-auto rounded-xl border border-slate-200 bg-slate-950 px-3 py-2 text-xs leading-relaxed text-slate-100 dark:border-slate-800">
                    {runOutput || "Click Run to execute your code."}
                  </pre>
                </div>
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white/80 shadow-sm backdrop-blur dark:border-slate-800 dark:bg-slate-900/60">
            <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold dark:border-slate-800">
              Chat
            </div>

            <div className="h-[420px] overflow-y-auto px-4 py-3">
              <div className="space-y-2 text-sm">
                {chat.length === 0 ? (
                  <div className="text-slate-500 dark:text-slate-400">
                    No messages yet. Say hi.
                  </div>
                ) : (
                  chat.map((msg, index) => (
                    <div
                      key={index}
                      className={[
                        "max-w-[90%] rounded-2xl px-3 py-2 leading-relaxed shadow-sm",
                        String(msg).startsWith("Me:")
                          ? "ml-auto bg-blue-600 text-white"
                          : "mr-auto border border-slate-200 bg-white text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
                      ].join(" ")}
                    >
                      {msg}
                    </div>
                  ))
                )}
                <div ref={chatEndRef} />
              </div>
            </div>

            <div className="border-t border-slate-200 p-3 dark:border-slate-800">
              <div className="flex gap-2">
                <input
                  className="flex-1 rounded-xl border border-slate-200 bg-white/90 px-3 py-2 text-sm outline-none backdrop-blur ring-blue-500 focus:ring-2 dark:border-slate-800 dark:bg-slate-950/70"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Type message..."
                />
                <button
                  className="rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-blue-700 active:translate-y-0 active:bg-blue-800 disabled:opacity-50 disabled:hover:translate-y-0"
                  onClick={sendMessage}
                  disabled={!socket.connected || roomStatus !== "joined"}
                  type="button"
                >
                  Send
                </button>
              </div>
              <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Tip: open this room in another tab to test sync.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default CodeEditor;