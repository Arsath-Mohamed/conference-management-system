const mongoose = require("mongoose");

const paperSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 200 },
  abstract: { type: String, required: true, maxlength: 10000 },
  authorId: { type: String, required: true },
  authorName: { type: String, required: true, maxlength: 100 },
  
  // New: Link to conference
  conferenceId: { type: mongoose.Schema.Types.ObjectId, ref: "Conference", required: true },
  
  // New: Topics/Categories
  topics: [{ type: String, maxlength: 80 }],
  
  // Refactor: Array of assigned reviewers
  reviewerIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  
  file: { type: String, default: null },
  finalFile: { type: String, default: null },

  status: {
    type: String,
    enum: ["pending", "under_review", "accepted", "rejected", "revision"],
    default: "pending"
  },

  // Author rebuttals to reviews
  rebuttals: [{
    reviewerId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    content: { type: String, required: true, maxlength: 5000 },
    createdAt: { type: Date, default: Date.now }
  }],

  schedule: {
    date: { type: String, default: null, maxlength: 10 },
    time: { type: String, default: null, maxlength: 5 },
    room: { type: String, default: null, maxlength: 100 }
  },

  // Final decision metadata
  conclusion: { type: String, default: null, maxlength: 500 },
  decidedAt: { type: Date, default: null },

  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model("Paper", paperSchema);