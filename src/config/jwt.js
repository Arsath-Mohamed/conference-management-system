const crypto = require("crypto");
const configuredSecret = (process.env.JWT_SECRET || "").trim();
const isPlaceholder = /^(your_|change.?me|replace.?me)/i.test(configuredSecret);
const jwtSecret = configuredSecret.length >= 32 && !isPlaceholder ? configuredSecret : null;

if (process.env.NODE_ENV === "production" && !jwtSecret) {
  throw new Error("JWT_SECRET must be set to a unique value of at least 32 characters in production.");
}

if (!jwtSecret) {
  console.warn("JWT_SECRET is not configured; using a temporary development secret.");
}

module.exports = jwtSecret || crypto.randomBytes(32).toString("hex");
