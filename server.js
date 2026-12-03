require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const multer = require("multer");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const mongoSanitize = require("express-mongo-sanitize");
const { rateLimit } = require("express-rate-limit");
const helmet = require("helmet");
const path = require("path");
const fs = require("fs");

const app = express();
const uploadsPath = path.join(__dirname, "uploads");
const frontendPath = path.join(__dirname, "frontend");
const isProduction = process.env.NODE_ENV === "production";
const mongoUri = (process.env.MONGO_URI || "").trim();
const configuredMongoUri = /^your_mongodb_uri_here$/i.test(mongoUri) ? "" : mongoUri;
const allowedOrigins = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map(origin => origin.trim())
  .filter(Boolean);
const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS);

if (allowedOrigins.includes("*") || allowedOrigins.some(origin => {
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.origin !== origin || (isProduction && parsedOrigin.protocol !== "https:");
  } catch {
    return true;
  }
})) {
  throw new Error("CORS_ORIGINS must contain exact origins (HTTPS only in production), never a wildcard.");
}
if (isProduction && !/^mongodb(?:\+srv)?:\/\//i.test(configuredMongoUri)) {
  throw new Error("A valid MONGO_URI must be configured before starting in production.");
}
const mongoUriUsesTls = /^mongodb\+srv:\/\//i.test(configuredMongoUri) &&
  !/[?&](?:tls|ssl)=false(?:&|$)/i.test(configuredMongoUri) ||
  /[?&](?:tls|ssl)=true(?:&|$)/i.test(configuredMongoUri);
if (isProduction && !mongoUriUsesTls) {
  throw new Error("MONGO_URI must enable TLS in production (mongodb+srv or tls=true).");
}
if (isProduction && (!Number.isInteger(trustProxyHops) || trustProxyHops < 1 || trustProxyHops > 5)) {
  throw new Error("TRUST_PROXY_HOPS must match the TLS-terminating proxy configuration in production.");
}

if (!fs.existsSync(uploadsPath)) fs.mkdirSync(uploadsPath, { recursive: true });

app.disable("x-powered-by");
app.set("trust proxy", isProduction ? trustProxyHops : false);

const cspDirectives = {
  defaultSrc: ["'self'"],
  baseUri: ["'self'"],
  connectSrc: ["'self'"],
  fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
  formAction: ["'self'"],
  frameAncestors: ["'self'"],
  frameSrc: ["'self'", "blob:"],
  imgSrc: ["'self'", "data:", "blob:"],
  objectSrc: ["'none'"],
  scriptSrc: ["'self'", "'unsafe-inline'"],
  scriptSrcAttr: ["'unsafe-inline'"],
  styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"]
};
if (isProduction) cspDirectives.upgradeInsecureRequests = [];

app.use(helmet({
  contentSecurityPolicy: { directives: cspDirectives },
  hsts: isProduction ? { maxAge: 15_552_000, includeSubDomains: true } : false,
  referrerPolicy: { policy: "strict-origin-when-cross-origin" }
}));
app.use((req, res, next) => {
  if (isProduction && !req.secure) {
    return res.status(400).send("HTTPS is required.");
  }
  next();
});
if (allowedOrigins.length) {
  app.use(cors({
    origin: allowedOrigins,
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    maxAge: 600
  }));
}
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());
app.use(mongoSanitize());
app.use(express.static(frontendPath));

const apiRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, message: "Too many requests. Try again later." }
});
const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, message: "Too many sign-in attempts. Try again later." }
});
const registrationRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, message: "Too many registration attempts. Try again later." }
});

app.use("/api/auth/login", loginRateLimit);
app.use("/api/auth/register", registrationRateLimit);
app.use("/api", apiRateLimit);

app.get("/api/health", (req, res) => {
  const readyState = mongoose.connection.readyState;
  const database = !configuredMongoUri
    ? "not_configured"
    : readyState === 1
      ? "connected"
      : readyState === 2
        ? "connecting"
        : "disconnected";

  res.json({
    success: true,
    data: {
      status: database === "connected" ? "ready" : "preview",
      database
    }
  });
});

app.use("/api", (req, res, next) => {
  const origin = req.get("origin");
  const requestOrigin = `${req.protocol}://${req.get("host")}`;
  const isAllowedOrigin = !origin || origin === requestOrigin || allowedOrigins.includes(origin);
  if (!isAllowedOrigin) {
    return res.status(403).json({ success: false, message: "Origin is not allowed." });
  }
  if (req.get("sec-fetch-site") === "cross-site" && !allowedOrigins.includes(origin)) {
    return res.status(403).json({ success: false, message: "Cross-site API requests are not allowed." });
  }
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      success: false,
      message: configuredMongoUri
        ? "Database is not connected. Check MONGO_URI and the database service."
        : "Database is not configured. Copy .env.example to .env and set MONGO_URI to enable API workflows."
    });
  }
  next();
});

app.use("/api/auth", require("./src/routes/auth"));
app.use("/api/papers", require("./src/routes/papers"));
app.use("/api/users", require("./src/routes/users"));
app.use("/api/settings", require("./src/routes/settings"));
app.use("/api/notifications", require("./src/routes/notifications"));
app.use("/api/conferences", require("./src/routes/conferences"));
app.use("/api/reviews", require("./src/routes/reviews"));
app.use("/api/dashboard", require("./src/routes/dashboard"));
app.use("/api/schedule", require("./src/routes/schedule"));

app.use("/api", (req, res) => {
  res.status(404).json({ success: false, message: "API route not found" });
});

app.get("*", (req, res) => {
  if (req.url.includes(".")) {
    return res.status(404).send("Not Found");
  }
  res.sendFile(path.join(frontendPath, "index.html"));
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ success: false, message: "File too large (max 5 MB)." });
    }
    return res.status(400).json({ success: false, message: err.message });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ success: false, message: "Request body is too large." });
  }
  if (err.code === "INVALID_FILE_TYPE") {
    return res.status(400).json({ success: false, message: err.message });
  }
  if (err) {
    console.error("[ERROR] Request failed.", err.message);
    return res.status(500).json({ success: false, message: "Internal server error." });
  }
  next();
});

function startServer(port = process.env.PORT || 5000, host = "0.0.0.0") {
  if (!configuredMongoUri) {
    console.warn("MONGO_URI is not configured; starting in frontend preview mode.");
  } else if ([0, 3].includes(mongoose.connection.readyState)) {
    mongoose.connect(configuredMongoUri)
      .then(() => console.log("MongoDB connected"))
      .catch(error => console.error("[DATABASE] MongoDB connection failed.", error.message));
  }

  const server = app.listen(port, host, () => {
    const address = server.address();
    console.log(`Server running on port ${address && address.port}`);
  });
  return server;
}

if (require.main === module) {
  startServer();
}

module.exports = { app, startServer };
