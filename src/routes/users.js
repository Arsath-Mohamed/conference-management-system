const express = require("express");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const User = require("../models/User");
const Paper = require("../models/Paper");
const Review = require("../models/Review");
const Notification = require("../models/Notification");
const { auth, isAdmin, isChair } = require("../middleware/auth");
const { removeUpload } = require("../utils/uploads");

const router = express.Router();

// Apply auth middleware to ALL routes
router.use(auth);

// GET all users (Admin only)
router.get("/", isAdmin, async (req, res) => {
  try {
    const users = await User.find().select("-password").sort({ createdAt: -1 });
    res.json({ success: true, data: users || [] });
  } catch (error) {
    console.error(`[ERROR] Users fetch failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// POST create user (Admin only)
router.post("/", isAdmin, async (req, res) => {
  try {
    const { name, email, password, role } = req.body;
    if (typeof name !== "string" || !name.trim() || name.trim().length > 100 ||
        typeof email !== "string" || email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) ||
        typeof password !== "string" || password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({
        success: false,
        message: "Enter a name (up to 100 characters), valid email address, and password of 8-72 bytes."
      });
    }
    if (role !== undefined && !["author", "reviewer", "chair", "admin"].includes(role)) {
      return res.status(400).json({ success: false, message: "Invalid user role." });
    }
    
    const normalizedEmail = email.trim().toLowerCase();
    const existingUser = await User.findOne({ email: new RegExp(`^${normalizedEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") });
    if (existingUser) {
      return res.status(400).json({ message: "Email already exists" });
    }
    
    const hashedPassword = await bcrypt.hash(password, 10);
    
    const user = new User({
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      role: role || "author"
    });
    
    await user.save();
    
    res.status(201).json({ 
      success: true,
      message: "User created successfully", 
      data: { id: user._id, name: user.name, email: user.email, role: user.role } 
    });
  } catch (error) {
    console.error(`[ERROR] User creation failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// PUT update user role (Admin only)
router.put("/:id/role", isAdmin, async (req, res) => {
  try {
    const { role } = req.body;
    if (!["author", "reviewer", "chair", "admin"].includes(role)) {
      return res.status(400).json({ success: false, message: "Invalid user role." });
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid user ID." });
    }
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }
    if (user.role === "admin" && role !== "admin" && await User.countDocuments({ role: "admin" }) <= 1) {
      return res.status(409).json({ success: false, message: "The last administrator cannot be demoted." });
    }
    user.role = role;
    await user.save();
    const safeUser = user.toObject();
    delete safeUser.password;
    res.json({ success: true, data: safeUser });
  } catch (error) {
    console.error(`[ERROR] User role update failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// DELETE user (Admin only)
router.delete("/:id", isAdmin, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid user ID." });
    }
    if (req.params.id === req.user.id) {
      return res.status(400).json({ success: false, message: "You cannot delete your own administrator account." });
    }
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ success: false, message: "User not found" });
    }
    if (user.role === "admin" && await User.countDocuments({ role: "admin" }) <= 1) {
      return res.status(409).json({ success: false, message: "The last administrator cannot be deleted." });
    }

    const papers = await Paper.find({ authorId: user._id.toString() }).select("_id file finalFile");
    const paperIds = papers.map(paper => paper._id);
    const assignedPapers = await Paper.find({ reviewerIds: user._id });
    await Promise.all([
      Paper.deleteMany({ authorId: user._id.toString() }),
      Review.deleteMany({ $or: [{ paperId: { $in: paperIds } }, { reviewerId: user._id }] }),
      Notification.deleteMany({ userId: user._id }),
      ...assignedPapers.map(async paper => {
        paper.reviewerIds = paper.reviewerIds.filter(id => id.toString() !== user._id.toString());
        paper.rebuttals = paper.rebuttals.filter(rebuttal => rebuttal.reviewerId.toString() !== user._id.toString());
        if (paper.reviewerIds.length === 0 && paper.status === "under_review") {
          paper.status = "pending";
        }
        await paper.save();
      })
    ]);
    await user.deleteOne();
    await Promise.all(papers.flatMap(paper => [
      removeUpload(paper.file),
      removeUpload(paper.finalFile)
    ]));

    res.json({ success: true, message: "User deleted successfully" });
  } catch (error) {
    console.error(`[ERROR] User deletion failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// GET reviewers list (for paper assignment)
router.get("/reviewers", isChair, async (req, res) => {
  try {
    const reviewers = await User.find({ role: "reviewer" }).select("name email _id");
    res.json({ success: true, data: reviewers || [] });
  } catch (error) {
    console.error(`[ERROR] Reviewers fetch failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

module.exports = router;