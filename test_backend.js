const http = require("http");

http.get("http://127.0.0.1:5000/health", (res) => {
  let data = "";
  res.on("data", (chunk) => { data += chunk; });
  res.on("end", () => {
    console.log("Health code:", res.statusCode);
    console.log("Health body:", data);
  });
}).on("error", (err) => {
  console.error("Health error:", err.message);
});

fetch("http://127.0.0.1:5000/run", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ language: "javascript", sourceCode: "console.log('test')" })
}).then(r => r.json()).then(res => console.log("Run response:", res)).catch(e => console.error("Run error:", e));
