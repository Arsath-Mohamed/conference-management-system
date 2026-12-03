const express = require("express");
const mongoose = require("mongoose");
const Notification = require("../models/Notification");
const { auth } = require("../middleware/auth");

const router = express.Router();

router.use(auth);

// GET my notifications
router.get("/", async (req, res) => {
  try {
    const notifications = await Notification.find({ userId: req.user.id })
      .sort({ createdAt: -1 })
      .limit(20);
    res.json({ success: true, data: notifications || [] });
  } catch (error) {
    console.error(`[ERROR] Notifications fetch failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// PUT mark as read
router.put("/:id/read", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid notification ID." });
    }
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.id },
      { read: true },
      { new: true }
    );
    if (!notification) {
      return res.status(404).json({ success: false, message: "Notification not found." });
    }
    res.json({ success: true, message: "Read" });
  } catch (error) {
    console.error(`[ERROR] Notification update failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// DELETE my notifications
router.delete("/", async (req, res) => {
  try {
    await Notification.deleteMany({ userId: req.user.id });
    res.json({ success: true, message: "Cleared" });
  } catch (error) {
    console.error(`[ERROR] Notifications clear failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

module.exports = router;
