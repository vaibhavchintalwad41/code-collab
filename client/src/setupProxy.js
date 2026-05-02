const { createProxyMiddleware } = require("http-proxy-middleware");

module.exports = function (app) {
  // Proxy API + Socket.IO to backend (works for remote tunnel too)
  app.use(
    ["/run", "/health", "/socket.io"],
    createProxyMiddleware({
      target: "http://127.0.0.1:5000",
      changeOrigin: true,
      ws: true
    })
  );
};

