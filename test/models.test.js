const assert = require("node:assert/strict");
const { test } = require("node:test");
const mongoose = require("mongoose");
const Conference = require("../src/models/Conference");
const Paper = require("../src/models/Paper");
const Review = require("../src/models/Review");
const User = require("../src/models/User");

test("user email values are trimmed and normalized to lowercase", () => {
  const user = new User({
    name: "Test User",
    email: "  AUTHOR@EXAMPLE.COM ",
    password: "hashed-password"
  });

  assert.equal(user.email, "author@example.com");
  assert.equal(user.role, "author");
});

test("paper workflow accepts the under-review state and rejects unknown states", () => {
  const paper = new Paper({
    title: "Test paper",
    abstract: "A test abstract",
    authorId: new mongoose.Types.ObjectId().toString(),
    authorName: "Test Author",
    conferenceId: new mongoose.Types.ObjectId(),
    status: "under_review"
  });
  assert.equal(paper.validateSync(), undefined);

  paper.status = "invisible";
  assert.equal(paper.validateSync().errors.status.kind, "enum");
});

test("conference dates and review scores are validated by their schemas", () => {
  const conference = new Conference({
    name: "Conference",
    description: "Test event",
    startDate: new Date("2026-10-02"),
    endDate: new Date("2026-10-01")
  });
  assert.ok(conference.validateSync().errors.endDate);

  const review = new Review({
    paperId: new mongoose.Types.ObjectId(),
    reviewerId: new mongoose.Types.ObjectId(),
    reviewerName: "Reviewer",
    rating: 6,
    comments: "Test review",
    recommendation: "accept"
  });
  assert.equal(review.validateSync().errors.rating.kind, "max");
});
