const express = require("express");
const multer = require("multer");
const mongoose = require("mongoose");
const crypto = require("crypto");
const fs = require("fs/promises");
const path = require("path");
const { rateLimit } = require("express-rate-limit");
const Paper = require("../models/Paper");
const Conference = require("../models/Conference");
const User = require("../models/User");
const Review = require("../models/Review");
const Notification = require("../models/Notification");
const Settings = require("../models/Settings");
const { auth, isChair, isReviewer } = require("../middleware/auth");
const { sendEmail } = require("../utils/mailer");
const { uploadsDirectory, removeUpload } = require("../utils/uploads");
const { normalizeStringList } = require("../utils/validation");

const router = express.Router();
const uploadRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, message: "Too many upload attempts. Try again later." }
});
const isValidScheduleDate = value => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const isAuthor = (req, res, next) => {
  if (req.user.role !== "author") {
    return res.status(403).json({ success: false, message: "Only authors can submit and update papers." });
  }
  next();
};

const storage = multer.diskStorage({
  destination: uploadsDirectory,
  filename: (req, file, cb) => cb(null, `${crypto.randomBytes(16).toString("hex")}.pdf`)
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype === "application/pdf" && path.extname(file.originalname).toLowerCase() === ".pdf") cb(null, true);
    else {
      const error = new Error("Only PDF files are allowed.");
      error.code = "INVALID_FILE_TYPE";
      cb(error);
    }
  }
});

async function hasPdfSignature(filePath) {
  const file = await fs.open(filePath, "r");
  try {
    const header = Buffer.alloc(5);
    const { bytesRead } = await file.read(header, 0, header.length, 0);
    return bytesRead === header.length && header.toString("ascii") === "%PDF-";
  } finally {
    await file.close();
  }
}

async function rejectPaperUpload(req, res, status, message) {
  if (req.file) await fs.unlink(req.file.path);
  return res.status(status).json({ success: false, message });
}

// Applying auth to all paper routes
router.use(auth);

router.get("/reviewers/list", isChair, async (req, res) => {
  try {
    const reviewers = await User.find({ role: "reviewer" }).select("name email _id");
    res.json({ success: true, data: reviewers || [] });
  } catch (error) {
    console.error(`[ERROR] Reviewer list failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// GET papers list
router.get("/", async (req, res) => {
  try {
    let papers;
    const userId = req.user.id;

    if (req.user.role === "admin" || req.user.role === "chair") {
      // Chairs see all papers + how many reviews they have
      const rawPapers = await Paper.find().populate("conferenceId", "name").sort({ createdAt: -1 }).lean();
      papers = await Promise.all(rawPapers.map(async p => {
        const reviewCount = await Review.countDocuments({ paperId: p._id });
        return { ...p, reviewCount };
      }));
    } else if (req.user.role === "reviewer") {
      // Reviewers see assigned papers + if they've reviewed them
      const rawPapers = await Paper.find({ reviewerIds: userId }).populate("conferenceId", "name").sort({ createdAt: -1 }).lean();
      papers = await Promise.all(rawPapers.map(async p => {
        const myReview = await Review.findOne({ paperId: p._id, reviewerId: userId });
        // Blind Review: Hide author name in list
        delete p.authorName;
        delete p.authorId;
        delete p.reviewerIds;
        return { 
          ...p, 
          isReviewed: !!myReview,
          reviewDecision: myReview?.recommendation,
          reviewRating: myReview?.rating
        };
      }));
    } else {
      // Authors see their own papers. Admin/Chair can explicitly filter if needed.
      const authorFilter = (req.user.role === "admin" || req.user.role === "chair") 
        ? (req.query.authorId || userId) 
        : userId;
      papers = await Paper.find({ authorId: authorFilter }).populate("conferenceId", "name").sort({ createdAt: -1 });
    }

    res.json({ success: true, data: papers || [] });
  } catch (error) {
    console.error(`[ERROR] Papers fetch failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

router.get("/:id/file/:variant", async (req, res, next) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id) || !["paper", "final"].includes(req.params.variant)) {
      return res.status(400).json({ success: false, message: "Invalid document request." });
    }

    const paper = await Paper.findById(req.params.id).select("authorId reviewerIds file finalFile");
    if (!paper) return res.status(404).json({ success: false, message: "Paper not found." });

    const isOwner = paper.authorId.toString() === req.user.id;
    const isAssignedReviewer = paper.reviewerIds.some(id => id.toString() === req.user.id);
    const isPowerUser = req.user.role === "admin" || req.user.role === "chair";
    if (!isOwner && !isPowerUser && (req.params.variant === "final" || !isAssignedReviewer)) {
      return res.status(403).json({ success: false, message: "You cannot access this document." });
    }

    const filename = req.params.variant === "final" ? paper.finalFile : paper.file;
    if (!filename) return res.status(404).json({ success: false, message: "Document not found." });

    const filePath = path.join(uploadsDirectory, path.basename(filename));
    res.set({
      "Cache-Control": "private, no-store",
      "Content-Disposition": 'inline; filename="paper.pdf"',
      "Content-Security-Policy": "sandbox",
      "X-Content-Type-Options": "nosniff"
    });
    res.type("application/pdf");
    res.sendFile(filePath, { dotfiles: "deny" }, error => {
      if (error && !res.headersSent) next(error);
    });
  } catch (error) {
    console.error(`[ERROR] Paper file access failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// GET single paper details (Anonymized for Reviewers)
router.get("/:id", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid paper ID." });
    }

    const paper = await Paper.findById(req.params.id).populate("conferenceId", "name topics").lean();
    if (!paper) return res.status(404).json({ message: "Paper not found" });

    const reviews = await Review.find({ paperId: req.params.id }).sort({ createdAt: -1 });
    
    // Authorization (Force toString() for safe comparison)
    const isAuthor = paper.authorId.toString() === req.user.id;
    const isReviewer = paper.reviewerIds.some(id => id.toString() === req.user.id);
    const isPowerUser = req.user.role === "admin" || req.user.role === "chair";

    if (!isAuthor && !isReviewer && !isPowerUser) {
      return res.status(403).json({ message: "Access denied" });
    }

    // Blind Review Logic: Hide Author details from Reviewers
    if (isReviewer && !isPowerUser) {
      delete paper.authorName;
      delete paper.authorId;
    }

    let resultReviews = [];
    if (isPowerUser) {
      resultReviews = reviews; // Chairs see everything
    } else if (isReviewer) {
      resultReviews = reviews.filter(r => r.reviewerId.toString() === req.user.id); // Reviewers see their own
    } else if (isAuthor && ["accepted", "rejected", "revision"].includes(paper.status)) {
      resultReviews = reviews.map((r, index) => ({
        _id: r._id,
        rating: r.rating,
        comments: r.comments,
        recommendation: r.recommendation,
        reviewerName: `Reviewer #${index + 1}`, // Anonymize
        createdAt: r.createdAt
      }));
    }

    res.json({ success: true, data: { paper, reviews: resultReviews } });
  } catch (error) {
    console.error(`[ERROR] Paper detail failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// POST new paper submission
router.post("/", isAuthor, uploadRateLimit, upload.single("file"), async (req, res) => {
  let paperSaved = false;
  try {
    const { title, abstract, conferenceId, topics } = req.body;
    if (typeof title !== "string" || !title.trim() || title.trim().length > 200 ||
        typeof abstract !== "string" || abstract.trim().length < 50 || abstract.length > 10000 ||
        !mongoose.isValidObjectId(conferenceId)) {
      return await rejectPaperUpload(
        req,
        res,
        400,
        "Provide a title, an abstract of at least 50 characters, and a valid conference."
      );
    }
    const normalizedTopics = normalizeStringList(topics);
    if (!normalizedTopics) {
      return await rejectPaperUpload(req, res, 400, "Topics must be text values (up to 20 topics, 80 characters each).");
    }
    if (!req.file) {
      return await rejectPaperUpload(req, res, 400, "Upload the paper as a PDF file.");
    }
    if (!(await hasPdfSignature(req.file.path))) {
      return await rejectPaperUpload(req, res, 400, "The uploaded file is not a valid PDF.");
    }

    const conference = await Conference.findById(conferenceId);
    if (!conference) {
      return await rejectPaperUpload(req, res, 404, "Conference not found.");
    }
    if (conference.status !== "open") {
      return await rejectPaperUpload(req, res, 400, "Submissions are closed for this conference.");
    }

    const paper = new Paper({
      title: title.trim(),
      abstract: abstract.trim(),
      conferenceId,
      topics: normalizedTopics,
      authorId: req.user.id,
      authorName: req.user.name,
      file: req.file?.filename,
      status: "pending"
    });

    await paper.save();
    paperSaved = true;
    
    // 🔥 Trigger Email to Author on Submission
    const author = await User.findById(req.user.id);
    if (author) {
      await sendEmail(
        author.email,
        `Paper Submission Received: ${paper.title}`,
        `Your paper "${paper.title}" has been successfully submitted. Our experts will review it soon.`
      );
    }

    res.json({ success: true, data: paper });
  } catch (error) {
    console.error(`[ERROR] Paper submission failed: ${error.message}`);
    if (req.file && !paperSaved) await removeUpload(req.file.filename);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// PUT upload final camera-ready version (Author only)
router.put("/:id/final", isAuthor, uploadRateLimit, upload.single("file"), async (req, res) => {
  let paperSaved = false;
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return await rejectPaperUpload(req, res, 400, "Invalid paper ID.");
    }
    const paper = await Paper.findById(req.params.id);
    if (!paper) return await rejectPaperUpload(req, res, 404, "Paper not found.");

    if (paper.authorId.toString() !== req.user.id) {
      return await rejectPaperUpload(req, res, 403, "Only the author can upload the final version.");
    }

    if (paper.status !== "accepted") {
      return await rejectPaperUpload(req, res, 403, "Final version can only be uploaded for accepted papers.");
    }
    if (!req.file) return res.status(400).json({ success: false, message: "Upload the final paper as a PDF file." });
    if (!(await hasPdfSignature(req.file.path))) {
      return await rejectPaperUpload(req, res, 400, "The uploaded file is not a valid PDF.");
    }

    const previousFinalFile = paper.finalFile;
    paper.finalFile = req.file.filename;
    await paper.save();
    paperSaved = true;
    await removeUpload(previousFinalFile);
    
    // Notify Chair/Admin
    const chairs = await User.find({ role: { $in: ["chair", "admin"] } });
    for (const chair of chairs) {
      await Notification.create({
        userId: chair._id,
        message: `Final camera-ready version uploaded for: ${paper.title}`,
        link: `/pages/paper-detail.html?id=${paper._id}`
      });
    }
    
    res.json({ success: true, message: "Final camera-ready version uploaded successfully.", data: paper });
  } catch (error) {
    console.error(`[ERROR] Paper final upload failed: ${error.message}`);
    if (req.file && !paperSaved) await removeUpload(req.file.filename);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// PUT upload a revised manuscript after a revision decision (Author only)
router.put("/:id/revision", isAuthor, uploadRateLimit, upload.single("file"), async (req, res) => {
  let paperSaved = false;
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return await rejectPaperUpload(req, res, 400, "Invalid paper ID.");
    }
    const paper = await Paper.findById(req.params.id);
    if (!paper) return await rejectPaperUpload(req, res, 404, "Paper not found.");

    if (paper.authorId.toString() !== req.user.id) {
      return await rejectPaperUpload(req, res, 403, "Only the author can upload a revised manuscript.");
    }

    if (paper.status !== "revision") {
      return await rejectPaperUpload(req, res, 403, "A revised manuscript can only be uploaded after a revision decision.");
    }
    if (!req.file) return res.status(400).json({ success: false, message: "Upload the revised manuscript as a PDF file." });
    if (!(await hasPdfSignature(req.file.path))) {
      return await rejectPaperUpload(req, res, 400, "The uploaded file is not a valid PDF.");
    }

    const previousFiles = [...new Set([paper.file, paper.finalFile].filter(Boolean))];
    paper.file = req.file.filename;
    paper.finalFile = null;
    paper.status = "under_review";
    paper.conclusion = null;
    paper.decidedAt = null;
    paper.rebuttals = [];
    paper.schedule = { date: null, time: null, room: null };
    await paper.save();
    paperSaved = true;

    await Review.deleteMany({ paperId: paper._id });

    const [chairs, assignedReviewers] = await Promise.all([
      User.find({ role: { $in: ["chair", "admin"] } }).select("_id").lean(),
      User.find({ _id: { $in: paper.reviewerIds } }).select("_id").lean()
    ]);
    const recipientIds = new Set(
      [...chairs, ...assignedReviewers].map(user => user._id.toString())
    );
    if (recipientIds.size > 0) {
      await Notification.insertMany([...recipientIds].map(userId => ({
        userId,
        message: `A revised manuscript has been submitted for: ${paper.title}`,
        link: `/pages/paper-detail.html?id=${paper._id}`
      })));
    }

    await Promise.all(previousFiles.map(removeUpload));
    res.json({ success: true, message: "Revised manuscript uploaded successfully.", data: paper });
  } catch (error) {
    console.error(`[ERROR] Paper revision upload failed: ${error.message}`);
    if (req.file && !paperSaved) await removeUpload(req.file.filename);
    const message = paperSaved
      ? "The revised manuscript was saved, but follow-up processing failed. Contact the conference chair."
      : "Internal server error.";
    res.status(500).json({ success: false, message });
  }
});

// ASSIGN Reviewer
router.put("/:id/assign", isChair, async (req, res) => {
  try {
    const { reviewerId } = req.body;
    if (!mongoose.isValidObjectId(req.params.id) || !mongoose.isValidObjectId(reviewerId)) {
      return res.status(400).json({ success: false, message: "A valid reviewer is required." });
    }
    const reviewer = await User.findById(reviewerId);
    if (!reviewer || reviewer.role !== "reviewer") {
      return res.status(400).json({ success: false, message: "Selected user is not a reviewer." });
    }

    const paper = await Paper.findById(req.params.id);
    if (!paper) return res.status(404).json({ success: false, message: "Paper not found." });

    if (paper.reviewerIds.some(id => id.toString() === reviewerId)) {
      return res.status(400).json({ success: false, message: "Reviewer already assigned." });
    }

    paper.reviewerIds.push(reviewerId);
    paper.status = "under_review";
    await paper.save();
    await Notification.create({
      userId: reviewerId,
      message: `You have been assigned to review: ${paper.title}`,
      link: `/pages/paper-detail.html?id=${paper._id}`
    });
    await sendEmail(
      reviewer.email,
      `New Review Assignment: ${paper.title}`,
      `You have been assigned to review the paper: ${paper.title}. Login to the CMS to start your review.`
    );

    res.json({ success: true, data: paper });
  } catch (error) {
    console.error(`[ERROR] Reviewer assignment failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Could not assign the reviewer." });
  }
});

// SCHEDULE Presentation
router.put("/:id/schedule", isChair, async (req, res) => {
  try {
    const { date, time, room } = req.body;
    if (!isValidScheduleDate(date) ||
        typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) ||
        typeof room !== "string" || !room.trim() || room.trim().length > 100) {
      return res.status(400).json({ success: false, message: "A date, time, and room are required." });
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid paper ID." });
    }
    const paper = await Paper.findOneAndUpdate(
      { _id: req.params.id, status: "accepted" },
      { schedule: { date, time, room: room.trim() } },
      { new: true, runValidators: true }
    );
    if (!paper) return res.status(404).json({ success: false, message: "Accepted paper not found." });
    res.json({ success: true, data: paper });
  } catch (error) {
    console.error(`[ERROR] Paper scheduling failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// SUBMIT REVIEW
router.put("/:id/review", isReviewer, async (req, res) => {
  try {
    const { reviewComment, reviewRating, reviewDecision } = req.body;
    const paperId = req.params.id;
    const rating = Number(reviewRating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5 ||
        typeof reviewComment !== "string" || !reviewComment.trim() ||
        reviewComment.length > 5000 ||
        !["accept", "reject", "revision"].includes(reviewDecision)) {
      return res.status(400).json({
        success: false,
        message: "Provide a 1-5 rating, a comment up to 5,000 characters, and a valid recommendation."
      });
    }
    if (!mongoose.isValidObjectId(paperId)) {
      return res.status(400).json({ success: false, message: "Invalid paper ID." });
    }

    const paper = await Paper.findById(paperId);
    if (!paper) return res.status(404).json({ message: "Paper not found" });
    if (["accepted", "rejected"].includes(paper.status)) {
      return res.status(400).json({ success: false, message: "This paper's review process has been finalized." });
    }

    const isPowerUser = req.user.role === "admin" || req.user.role === "chair";
    if (!paper.reviewerIds.some(id => id.toString() === req.user.id) && !isPowerUser) {
      return res.status(403).json({ message: "Not authorized to review this paper." });
    }

    let review = await Review.findOne({ paperId, reviewerId: req.user.id });
    if (!review) {
      review = new Review({
        paperId,
        reviewerId: req.user.id,
        reviewerName: req.user.name
      });
    }

    review.rating = rating;
    review.comments = reviewComment.trim();
    review.recommendation = reviewDecision;
    review.createdAt = new Date();

    await review.save();
    
    // Status remains pending until final decision
    const reviewCount = await Review.countDocuments({ paperId });
    if (paper.reviewerIds.length > 0 && reviewCount >= paper.reviewerIds.length) {

      // 🔥 Trigger Email to Author
      const author = await User.findById(paper.authorId);
      if (author) {
        await sendEmail(
          author.email,
          `Paper Status Update: Reviewed`,
          `All reviews for your paper "${paper.title}" have been submitted. The chair will review the feedback and notify you when a decision is recorded. After that, you can view the reviews and submit a rebuttal if needed.`
        );
      }
    }

    // Notify Chairs
    const chairs = await User.find({ role: { $in: ["chair", "admin"] } });
    for (const chair of chairs) {
      await Notification.create({
        userId: chair._id,
        message: `New review submitted for: ${paper.title}`,
        link: `/pages/paper-detail.html?id=${paper._id}`
      });
    }
    
    res.json({ success: true, data: review });
  } catch (error) {
    console.error(`[ERROR] Review submission failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// SUBMIT REBUTTAL (Author only)
router.put("/:id/rebuttal", async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid paper ID." });
    }

    const { content, reviewerId } = req.body;
    const paper = await Paper.findById(req.params.id);
    
    if (!paper) return res.status(404).json({ message: "Paper not found" });
    if (paper.authorId.toString() !== req.user.id) {
      return res.status(403).json({ message: "Only the author can submit a rebuttal." });
    }
    if (typeof content !== "string" || !content.trim() || content.length > 5000 ||
        !mongoose.isValidObjectId(reviewerId) ||
        !paper.reviewerIds.some(id => id.toString() === reviewerId)) {
      return res.status(400).json({ success: false, message: "Provide a response for one of this paper's assigned reviewers." });
    }

    paper.rebuttals.push({
      reviewerId,
      content: content.trim(),
      createdAt: new Date()
    });

    await paper.save();

    // Notify Reviewer
    await Notification.create({
      userId: reviewerId,
      message: `Author has submitted a rebuttal for: ${paper.title}`,
      link: `/pages/paper-detail.html?id=${paper._id}`
    });

    res.json({ success: true, message: "Rebuttal submitted", data: paper });
  } catch (error) {
    console.error(`[ERROR] Rebuttal failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// PUT /api/papers/:id/decision
router.put("/:id/decision", isChair, async (req, res) => {
  try {
    const { decision } = req.body;
    if (!["accepted", "rejected", "revision"].includes(decision)) {
      return res.status(400).json({ success: false, message: "Decision must be accepted, rejected, or revision." });
    }
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid paper ID." });
    }

    const paper = await Paper.findById(req.params.id);
    if (!paper) return res.status(404).json({ message: "Paper not found" });

    // 1. Fetch all reviews for this paper
    const reviews = await Review.find({ paperId: req.params.id });
    
    // 2. Calculate Stats
    const totalReviews = reviews.length;
    const avgRating = totalReviews > 0 
      ? (reviews.reduce((sum, r) => sum + r.rating, 0) / totalReviews).toFixed(2) 
      : 0;
    
    const summary = {
      accept: reviews.filter(r => r.recommendation === "accept").length,
      reject: reviews.filter(r => r.recommendation === "reject").length,
      revision: reviews.filter(r => r.recommendation === "revision").length
    };

    // 3. Update Paper
    paper.status = decision;
    const verdictLabel = decision.toUpperCase();
    paper.conclusion = `Average Rating: ${avgRating}. Verdicts: ${summary.accept} Accept, ${summary.reject} Reject, ${summary.revision} Revision.`;
    paper.decidedAt = new Date();

    await paper.save();

    // 4. Notify Author
    const author = await User.findById(paper.authorId);
    await Notification.create({
      userId: paper.authorId,
      message: `Final decision for your paper "${paper.title}": ${verdictLabel}`,
      link: `/pages/paper-detail.html?id=${paper._id}`
    });

    // 🔥 Trigger Email Notification
    if (author) {
      let emailSubject = `Final Decision: ${paper.title}`;
      let emailText = `A final decision has been made for your paper "${paper.title}". Status: ${verdictLabel}. Please login to the CMS for more details.`;

      if (decision === "revision") {
        emailSubject = `Revision Requested: ${paper.title}`;
        emailText = `The chair has requested revisions for your paper "${paper.title}". Please review the feedback and upload a revised PDF from the paper details page. Your paper will return to review after you submit it.`;
      }

      await sendEmail(author.email, emailSubject, emailText);
    }

    // 5. Response
    res.json({
      success: true,
      message: "Decision finalized",
      data: {
        paper,
        stats: {
          averageRating: avgRating,
          totalReviews,
          decisionSummary: summary
        }
      }
    });
  } catch (error) {
    console.error(`[ERROR] Paper decision failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Internal server error." });
  }
});

// DELETE Paper
router.delete("/:id", isChair, async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: "Invalid paper ID." });
    }

    const paper = await Paper.findById(req.params.id);
    if (!paper) return res.status(404).json({ success: false, message: "Paper not found." });
    await Review.deleteMany({ paperId: paper._id });
    await Paper.findByIdAndDelete(paper._id);
    await Promise.all([removeUpload(paper.file), removeUpload(paper.finalFile)]);
    res.json({ success: true, message: "Paper and related reviews deleted." });
  } catch (error) {
    console.error(`[ERROR] Paper deletion failed: ${error.message}`);
    res.status(500).json({ success: false, message: "Could not delete the paper." });
  }
});

module.exports = router;