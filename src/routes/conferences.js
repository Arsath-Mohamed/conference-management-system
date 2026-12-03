const express = require("express");
const mongoose = require("mongoose");
const Conference = require("../models/Conference");
const Paper = require("../models/Paper");
const { auth, isChair } = require("../middleware/auth");
const { normalizeStringList } = require("../utils/validation");

const router = express.Router();

router.use(auth);

// GET all conferences
router.get("/", async (req, res) => {
  try {
    const conferences = await Conference.find().sort({ createdAt: -1 });
    res.json({ success: true, data: conferences || [] });
  } catch (error) {
    console.error(`[ERROR] Conferences fetch failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// GET single conference
router.get("/:id", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid conference ID." });
    }
    const conference = await Conference.findById(req.params.id);
    if (!conference) return res.status(404).json({ success: false, message: "Conference not found" });
    res.json({ success: true, data: conference });
  } catch (error) {
    console.error(`[ERROR] Conference fetch failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// POST create conference (Chair/Admin only)
router.post("/", isChair, async (req, res) => {
  try {
    const { name, description, topics: rawTopics, startDate, endDate, status } = req.body;
    if (typeof name !== "string" || !name.trim() || name.trim().length > 160 ||
        typeof description !== "string" || !description.trim() || description.length > 5000 ||
        typeof startDate !== "string" || typeof endDate !== "string") {
      return res.status(400).json({ success: false, message: "Name, description, start date, and end date are required." });
    }
    const topics = normalizeStringList(rawTopics);
    if (!topics) return res.status(400).json({ success: false, message: "Topics must be text values (up to 20 topics, 80 characters each)." });
    if (Number.isNaN(Date.parse(startDate)) || Number.isNaN(Date.parse(endDate)) ||
        Date.parse(startDate) > Date.parse(endDate)) {
      return res.status(400).json({ success: false, message: "Conference dates must be valid and the end date cannot be before the start date." });
    }
    if (status !== undefined && !["open", "closed", "finished"].includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid conference status." });
    }
    const conference = new Conference({
      name: name.trim(),
      description: description.trim(),
      topics,
      startDate,
      endDate,
      status: status || "open"
    });
    await conference.save();
    res.status(201).json({ success: true, data: conference });
  } catch (error) {
    console.error(`[ERROR] Conference create failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// PUT update conference (Chair/Admin only)
router.put("/:id", isChair, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid conference ID." });
    }
    const { name, description, topics: rawTopics, startDate, endDate, status } = req.body;
    const update = {};
    if (name !== undefined) {
      if (typeof name !== "string" || !name.trim() || name.trim().length > 160) {
        return res.status(400).json({ success: false, message: "Conference name must be 1-160 characters." });
      }
      update.name = name.trim();
    }
    if (description !== undefined) {
      if (typeof description !== "string" || !description.trim() || description.length > 5000) {
        return res.status(400).json({ success: false, message: "Conference description must be 1-5000 characters." });
      }
      update.description = description.trim();
    }
    if (rawTopics !== undefined) {
      const topics = normalizeStringList(rawTopics);
      if (!topics) return res.status(400).json({ success: false, message: "Topics must be text values (up to 20 topics, 80 characters each)." });
      update.topics = topics;
    }
    if (startDate !== undefined) update.startDate = startDate;
    if (endDate !== undefined) update.endDate = endDate;
    if (status !== undefined) update.status = status;
    if (status !== undefined && !["open", "closed", "finished"].includes(status)) {
      return res.status(400).json({ success: false, message: "Invalid conference status." });
    }
    if ((update.startDate && Number.isNaN(Date.parse(update.startDate))) ||
        (update.endDate && Number.isNaN(Date.parse(update.endDate)))) {
      return res.status(400).json({ success: false, message: "Conference dates must be valid." });
    }
    const currentConference = await Conference.findById(req.params.id).select("startDate endDate");
    if (!currentConference) return res.status(404).json({ success: false, message: "Conference not found" });
    const effectiveStartDate = update.startDate || currentConference.startDate;
    const effectiveEndDate = update.endDate || currentConference.endDate;
    if (new Date(effectiveStartDate) > new Date(effectiveEndDate)) {
      return res.status(400).json({ success: false, message: "The end date cannot be before the start date." });
    }

    const conference = await Conference.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true });
    if (!conference) return res.status(404).json({ success: false, message: "Conference not found" });

    res.json({ success: true, data: conference });
  } catch (error) {
    console.error(`[ERROR] Conference update failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// DELETE conference (Chair/Admin only)
router.delete("/:id", isChair, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid conference ID." });
    }
    const conference = await Conference.findById(req.params.id);
    if (!conference) return res.status(404).json({ success: false, message: "Conference not found" });

    // Also remove papers linked to this conference
    const paperCount = await Paper.countDocuments({ conferenceId: req.params.id });
    if (paperCount > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot delete: ${paperCount} paper(s) are linked to this conference. Remove them first.`
      });
    }

    await Conference.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: "Conference deleted successfully." });
  } catch (error) {
    console.error(`[ERROR] Conference delete failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

module.exports = router;
