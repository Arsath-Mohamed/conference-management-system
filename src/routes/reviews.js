const express = require("express");
const mongoose = require("mongoose");
const Paper = require("../models/Paper");
const Review = require("../models/Review");
const { auth } = require("../middleware/auth");

const router = express.Router();

router.use(auth);

// GET reviews for a paper
router.get("/", async (req, res) => {
  try {
    const { paperId } = req.query;
    if (!paperId || !mongoose.isValidObjectId(paperId)) {
      return res.status(400).json({ success: false, message: "A valid paperId is required." });
    }

    const paper = await Paper.findById(paperId).select("authorId reviewerIds status");
    if (!paper) return res.status(404).json({ success: false, message: "Paper not found." });

    const isChair = req.user.role === "admin" || req.user.role === "chair";
    const isAuthor = paper.authorId.toString() === req.user.id;
    const isAssignedReviewer = paper.reviewerIds.some(id => id.toString() === req.user.id);
    if (!isChair && !isAuthor && !isAssignedReviewer) {
      return res.status(403).json({ success: false, message: "You cannot access reviews for this paper." });
    }

    let reviews = await Review.find({ paperId }).sort({ createdAt: -1 }).lean();
    if (isChair) {
      return res.json({ success: true, data: reviews });
    }
    if (isAssignedReviewer) {
      reviews = reviews.filter(review => review.reviewerId.toString() === req.user.id);
      return res.json({ success: true, data: reviews });
    }
    if (!["accepted", "rejected", "revision"].includes(paper.status)) {
      return res.json({ success: true, data: [] });
    }

    reviews = reviews.map((review, index) => ({
      _id: review._id,
      paperId: review.paperId,
      rating: review.rating,
      comments: review.comments,
      recommendation: review.recommendation,
      reviewerName: `Reviewer #${index + 1}`,
      createdAt: review.createdAt
    }));
    res.json({ success: true, data: reviews });
  } catch (error) {
    console.error(`[ERROR] Reviews fetch failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

module.exports = router;
