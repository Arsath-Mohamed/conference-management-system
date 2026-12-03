const jwt = require("jsonwebtoken");
const User = require("../models/User");
const SECRET = require("../config/jwt");

async function auth(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.startsWith("Bearer ")
    ? authHeader.substring(7)
    : req.cookies?.conference_session;

  if (!token) {
    return res.status(401).json({ success: false, message: "No token provided" });
  }

  try {
    const decoded = jwt.verify(token, SECRET, { algorithms: ["HS256"] });
    const user = await User.findById(decoded.id).select("_id email name role").lean();
    if (!user) {
      return res.status(401).json({ success: false, message: "Invalid token" });
    }
    req.user = {
      id: user._id.toString(),
      email: user.email,
      name: user.name,
      role: user.role
    };
    next();
  } catch (error) {
    if (error.name === "JsonWebTokenError" || error.name === "TokenExpiredError" || error.name === "CastError") {
      return res.status(401).json({ success: false, message: "Invalid token" });
    }
    console.error("[ERROR] Authentication lookup failed.", error.message);
    return res.status(503).json({ success: false, message: "Authentication service is unavailable." });
  }
}

function isAdmin(req, res, next) {
  if (req.user.role !== "admin") {
    return res.status(403).json({ message: "Admin access required" });
  }
  next();
}

function isChair(req, res, next) {
  if (req.user.role !== "chair" && req.user.role !== "admin") {
    return res.status(403).json({ message: "Chair access required" });
  }
  next();
}

function isReviewer(req, res, next) {
  if (req.user.role !== "reviewer" && req.user.role !== "chair" && req.user.role !== "admin") {
    return res.status(403).json({ message: "Reviewer access required" });
  }
  next();
}

module.exports = { auth, isAdmin, isChair, isReviewer };
