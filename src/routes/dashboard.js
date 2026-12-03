const express = require("express");
const Paper = require("../models/Paper");
const User = require("../models/User");
const { auth } = require("../middleware/auth");

const router = express.Router();

router.use(auth);

// GET /api/dashboard
router.get("/", async (req, res) => {
  try {
    const isChair = req.user.role === "admin" || req.user.role === "chair";
    const paperFilter = isChair
      ? {}
      : req.user.role === "reviewer"
        ? { reviewerIds: req.user.id }
        : { authorId: req.user.id };
    const [totalPapers, accepted, pending, usersCount] = await Promise.all([
      Paper.countDocuments(paperFilter),
      Paper.countDocuments({ ...paperFilter, status: "accepted" }),
      Paper.countDocuments({ ...paperFilter, status: { $in: ["pending", "under_review"] } }),
      isChair ? User.countDocuments() : Promise.resolve(null)
    ]);

    const stats = {
      totalPapers,
      accepted,
      pending,
      users: usersCount
    };
    
    res.json({ success: true, data: stats || {} });
  } catch (error) {
    console.error(`[ERROR] Dashboard fetch failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

module.exports = router;
