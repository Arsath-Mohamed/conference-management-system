const express = require("express");
const Settings = require("../models/Settings");
const { auth, isChair } = require("../middleware/auth");

const router = express.Router();

// GET global settings
router.get("/", async (req, res) => {
  try {
    let settings = await Settings.findOne();
    if (!settings) {
      settings = new Settings();
      await settings.save();
    }
    res.json({ success: true, data: settings });
  } catch (error) {
    console.error(`[ERROR] Settings fetch failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// UPDATE global settings (Chair/Admin only)
router.put("/", auth, isChair, async (req, res) => {
  try {
    const { 
      isConferenceAnnounced, 
      name, 
      description, 
      submissionDeadline, 
      eventDate, 
      location 
    } = req.body;

    if (isConferenceAnnounced !== undefined && typeof isConferenceAnnounced !== "boolean") {
      return res.status(400).json({ success: false, message: "isConferenceAnnounced must be a boolean." });
    }
    if (name !== undefined && (typeof name !== "string" || !name.trim() || name.trim().length > 160)) {
      return res.status(400).json({ success: false, message: "Name must be 1-160 characters." });
    }
    if (description !== undefined && (typeof description !== "string" || description.length > 5000)) {
      return res.status(400).json({ success: false, message: "Description must be at most 5,000 characters." });
    }
    if (location !== undefined && (typeof location !== "string" || location.trim().length > 200)) {
      return res.status(400).json({ success: false, message: "Location must be at most 200 characters." });
    }
    for (const [label, value] of [["submissionDeadline", submissionDeadline], ["eventDate", eventDate]]) {
      if (value !== undefined && value !== null &&
          (typeof value !== "string" || Number.isNaN(Date.parse(value)))) {
        return res.status(400).json({ success: false, message: `${label} must be a valid date.` });
      }
    }
    
    let settings = await Settings.findOne();
    if (!settings) {
      settings = new Settings();
    }
    
    if (isConferenceAnnounced !== undefined) settings.isConferenceAnnounced = isConferenceAnnounced;
    if (name !== undefined) settings.name = name.trim();
    if (description !== undefined) settings.description = description.trim();
    if (submissionDeadline !== undefined) settings.submissionDeadline = submissionDeadline;
    if (eventDate !== undefined) settings.eventDate = eventDate;
    if (location !== undefined) settings.location = location.trim();

    await settings.save();
    
    res.json({ success: true, data: settings });
  } catch (error) {
    console.error(`[ERROR] Settings update failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

module.exports = router;
