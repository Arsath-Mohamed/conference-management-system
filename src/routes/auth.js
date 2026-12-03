const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const SECRET = require("../config/jwt");

const router = express.Router();
const allowedRoles = ["author", "reviewer"];
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const sessionDurationMs = 8 * 60 * 60 * 1000;
const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict",
  path: "/api"
};

// Register
router.post("/register", async (req, res) => {
  try {
    const { name, email, password, role } = req.body;
    if (typeof name !== "string" || !name.trim() || name.trim().length > 100 ||
        typeof email !== "string" || email.trim().length > 254 || !emailPattern.test(email.trim()) ||
        typeof password !== "string" || password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({
        success: false,
        message: "Enter a name (up to 100 characters), a valid email address, and a password of 8-72 bytes."
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const finalRole = allowedRoles.includes(role) ? role : "author";
    const existingUser = await User.findOne({ email: new RegExp(`^${escapeRegex(normalizedEmail)}$`, "i") });
    if (existingUser) {
      return res.status(409).json({ success: false, message: "An account with this email already exists." });
    }
    
    const hashedPassword = await bcrypt.hash(password, 10);
    
    const user = new User({
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      role: finalRole
    });
    
    await user.save();
    
    res.status(201).json({ 
      success: true,
      message: "User registered successfully", 
      data: { id: user._id, name: user.name, email: user.email, role: user.role } 
    });
  } catch (error) {
    console.error(`[ERROR] Register failed: ${error.message}`);
    if (error.code === 11000) {
      return res.status(409).json({ success: false, message: "An account with this email already exists." });
    }
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// Login
router.post("/login", async (req, res) => {
  try {
    const { email, password, roleGroup } = req.body;
    if (!["user", "admin"].includes(roleGroup)) {
      return res.status(400).json({ success: false, message: "Select the correct sign-in portal." });
    }
    if (typeof email !== "string" || email.trim().length > 254 || !emailPattern.test(email.trim()) ||
        typeof password !== "string" || !password || Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({ success: false, message: "Enter a valid email address and password." });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const user = await User.findOne({ email: new RegExp(`^${escapeRegex(normalizedEmail)}$`, "i") });
    const isValidPassword = user ? await bcrypt.compare(password, user.password) : false;
    if (!user || !isValidPassword) {
      return res.status(401).json({ message: "Invalid credentials" });
    }
    
    if (roleGroup === "admin") {
      if (user.role !== "admin" && user.role !== "chair") {
        return res.status(403).json({ success: false, message: "This login is for administrators only." });
      }
    } else {
      if (user.role === "admin" || user.role === "chair") {
        return res.status(403).json({ success: false, message: "Administrators must use the executive login portal." });
      }
    }
    
    const token = jwt.sign(
      { id: user._id, email: user.email, role: user.role, name: user.name },
      SECRET,
      { expiresIn: "8h", algorithm: "HS256" }
    );
    res.cookie("conference_session", token, { ...sessionCookieOptions, maxAge: sessionDurationMs });
    
    res.json({
      success: true,
      data: {
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          role: user.role
        }
      }
    });
  } catch (error) {
    console.error(`[ERROR] Login failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

router.post("/logout", (req, res) => {
  res.clearCookie("conference_session", sessionCookieOptions);
  res.json({ success: true });
});

module.exports = router;
