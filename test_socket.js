const io = require("socket.io-client");
const socket = io("http://localhost:3000", { transports: ["polling", "websocket"] });

socket.on("connect", () => {
  console.log("Socket connected through proxy!");
  socket.emit("join-room", "test-room", (res) => {
    console.log("Join room cb:", res);
    process.exit(0);
  });
});

socket.on("connect_error", (err) => {
  console.error("Socket error:", err.message);
  process.exit(1);
});

setTimeout(() => {
  console.log("Timeout connecting to socket.io");
  process.exit(1);
}, 5000);
