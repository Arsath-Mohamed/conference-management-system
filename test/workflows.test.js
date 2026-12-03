const assert = require("node:assert/strict");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const path = require("node:path");
const { test } = require("node:test");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server-core");

test("author, reviewer, and organizer can complete the conference workflow", async () => {
  const database = await MongoMemoryServer.create();
  process.env.MONGO_URI = database.getUri("conference_workflow_test");
  process.env.JWT_SECRET = "test-only-random-secret-for-workflow-suite";
  process.env.NODE_ENV = "test";

  const User = require("../src/models/User");
  const Paper = require("../src/models/Paper");
  const Review = require("../src/models/Review");
  const Notification = require("../src/models/Notification");
  const { startServer } = require("../server");
  const uploadDirectory = path.join(__dirname, "..", "uploads");
  let server;
  const uploadedFiles = [];
  let preexistingUploads = new Set();

  try {
    await mongoose.connect(process.env.MONGO_URI);
    const admin = await User.create({
      name: "Test Organizer",
      email: "organizer@example.test",
      password: await bcrypt.hash("TestAccount123!", 4),
      role: "admin"
    });
    const chair = await User.create({
      name: "Test Chair",
      email: "chair@example.test",
      password: admin.password,
      role: "chair"
    });

    server = startServer(0, "127.0.0.1");
    await once(server, "listening");
    await mongoose.connection.asPromise();
    preexistingUploads = new Set(await fs.readdir(uploadDirectory));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    async function request(url, { token, ...options } = {}) {
      const headers = { ...options.headers };
      if (token) {
        if (token.startsWith("conference_session=")) headers.Cookie = token;
        else headers.Authorization = `Bearer ${token}`;
      }
      if (options.body && !(options.body instanceof FormData)) {
        headers["Content-Type"] = "application/json";
        options.body = JSON.stringify(options.body);
      }

      const response = await fetch(`${baseUrl}${url}`, { ...options, headers });
      const body = await response.json();
      return { status: response.status, body };
    }

    async function register(email, name, role = "author") {
      const result = await request("/api/auth/register", {
        method: "POST",
        body: { email, name, password: "TestAccount123!", role }
      });
      assert.equal(result.status, 201);
      return result.body.data;
    }

    async function login(email, roleGroup) {
      const response = await fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password: "TestAccount123!", roleGroup })
      });
      const result = await response.json();
      assert.equal(response.status, 200);
      assert.equal(result.data.token, undefined);
      const cookie = response.headers.get("set-cookie");
      assert.match(cookie, /HttpOnly/i);
      assert.match(cookie, /SameSite=Strict/i);
      return { ...result.data, token: cookie.split(";")[0] };
    }

    const author = await register("AUTHOR@example.test", "Test Author", "author");
    const reviewer = await register("reviewer@example.test", "Test Reviewer", "reviewer");
    const escalated = await register("escalated@example.test", "Escalation Attempt", "admin");
    assert.equal(escalated.role, "author");

    const authorSession = await login(author.email, "user");
    const reviewerSession = await login(reviewer.email, "user");
    const adminSession = await login(admin.email, "admin");
    assert.equal((await request("/api/dashboard")).status, 401);
    assert.equal((await request("/api/auth/login", {
      method: "POST",
      body: { email: admin.email, password: "TestAccount123!", roleGroup: "user" }
    })).status, 403);
    assert.equal((await request("/api/auth/login", {
      method: "POST",
      body: { email: admin.email, password: "TestAccount123!" }
    })).status, 400);
    assert.equal((await request("/api/auth/register", {
      method: "POST",
      body: { email: "author@example.test", name: "Duplicate", password: "TestAccount123!" }
    })).status, 409);

    const health = await request("/api/health");
    assert.equal(health.body.data.database, "connected");
    assert.equal((await request("/api/papers/not-a-valid-id/rebuttal", {
      method: "PUT",
      token: authorSession.token,
      body: { content: "A test response.", reviewerId: reviewer.id }
    })).status, 400);

    const settings = await request("/api/settings");
    assert.equal(settings.status, 200);
    const updatedSettings = await request("/api/settings", {
      method: "PUT",
      token: adminSession.token,
      body: { name: "Northstar Test Conference", isConferenceAnnounced: true }
    });
    assert.equal(updatedSettings.body.data.name, "Northstar Test Conference");

    const invalidConference = await request("/api/conferences", {
      method: "POST",
      token: adminSession.token,
      body: {
        name: "Invalid dates",
        description: "Invalid test conference",
        startDate: "2027-06-12",
        endDate: "2027-06-10"
      }
    });
    assert.equal(invalidConference.status, 400);

    const conferenceResponse = await request("/api/conferences", {
      method: "POST",
      token: adminSession.token,
      body: {
        name: "Workflow Test Conference",
        description: "An event for integration tests.",
        topics: ["Systems", "Accessibility"],
        startDate: "2027-06-10",
        endDate: "2027-06-12"
      }
    });
    assert.equal(conferenceResponse.status, 201);
    const conference = conferenceResponse.body.data;
    assert.equal((await request(`/api/conferences/${conference._id}`, { token: authorSession.token })).status, 200);
    assert.equal((await request("/api/conferences", { token: authorSession.token })).status, 200);

    const closedConference = await request(`/api/conferences/${conference._id}`, {
      method: "PUT",
      token: adminSession.token,
      body: { status: "closed" }
    });
    assert.equal(closedConference.status, 200);
    const closedSubmission = new FormData();
    closedSubmission.append("title", "Closed submission");
    closedSubmission.append("abstract", "x".repeat(80));
    closedSubmission.append("conferenceId", conference._id);
    closedSubmission.append("file", new Blob(["%PDF-1.4 test"], { type: "application/pdf" }), "closed.pdf");
    assert.equal((await request("/api/papers", {
      method: "POST",
      token: authorSession.token,
      body: closedSubmission
    })).status, 400);
    const filesAfterClosedSubmission = await fs.readdir(uploadDirectory);
    assert.deepEqual(filesAfterClosedSubmission.filter(file => !preexistingUploads.has(file)), []);

    const invalidFileSubmission = new FormData();
    invalidFileSubmission.append("title", "Unsupported file");
    invalidFileSubmission.append("abstract", "x".repeat(80));
    invalidFileSubmission.append("conferenceId", conference._id);
    invalidFileSubmission.append("file", new Blob(["not a pdf"], { type: "text/plain" }), "notes.txt");
    assert.equal((await request("/api/papers", {
      method: "POST",
      token: authorSession.token,
      body: invalidFileSubmission
    })).status, 400);
    const spoofedPdfSubmission = new FormData();
    spoofedPdfSubmission.append("title", "Spoofed PDF");
    spoofedPdfSubmission.append("abstract", "x".repeat(80));
    spoofedPdfSubmission.append("conferenceId", conference._id);
    spoofedPdfSubmission.append("file", new Blob(["not a PDF"], { type: "application/pdf" }), "spoofed.pdf");
    assert.equal((await request("/api/papers", {
      method: "POST",
      token: authorSession.token,
      body: spoofedPdfSubmission
    })).status, 400);
    await request(`/api/conferences/${conference._id}`, {
      method: "PUT",
      token: adminSession.token,
      body: { status: "open" }
    });

    const submission = new FormData();
    submission.append("title", "Testing a complete workflow");
    submission.append("abstract", "A sufficiently detailed abstract for verifying submissions and peer review in this conference management test.");
    submission.append("conferenceId", conference._id);
    submission.append("topics", "Systems");
    submission.append("file", new Blob(["%PDF-1.4 integration test"], { type: "application/pdf" }), "workflow.pdf");
    const paperResponse = await request("/api/papers", {
      method: "POST",
      token: authorSession.token,
      body: submission
    });
    assert.equal(paperResponse.status, 200);
    const paper = paperResponse.body.data;
    uploadedFiles.push(paper.file);
    assert.equal(paper.status, "pending");
    assert.equal((await fetch(`${baseUrl}/uploads/${paper.file}`)).status, 404);
    assert.equal((await fetch(`${baseUrl}/api/papers/${paper._id}/file/paper`)).status, 401);
    const ownerFile = await fetch(`${baseUrl}/api/papers/${paper._id}/file/paper`, {
      headers: { Cookie: authorSession.token }
    });
    assert.equal(ownerFile.status, 200);
    assert.equal(ownerFile.headers.get("content-type"), "application/pdf");
    assert.equal(await ownerFile.text(), "%PDF-1.4 integration test");

    const reviewerListDenied = await request("/api/users/reviewers", { token: authorSession.token });
    assert.equal(reviewerListDenied.status, 403);
    const reviewerList = await request("/api/users/reviewers", { token: adminSession.token });
    assert.equal(reviewerList.status, 200);
    assert.ok(reviewerList.body.data.some(item => item._id === reviewer.id));
    assert.equal((await request("/api/papers/reviewers/list", {
      token: adminSession.token
    })).status, 200);
    assert.equal((await request("/api/papers/reviewers/list", {
      token: reviewerSession.token
    })).status, 403);

    const assignment = await request(`/api/papers/${paper._id}/assign`, {
      method: "PUT",
      token: adminSession.token,
      body: { reviewerId: reviewer.id }
    });
    assert.equal(assignment.status, 200);
    assert.equal(assignment.body.data.status, "under_review");
    assert.equal((await request(`/api/papers/${paper._id}/assign`, {
      method: "PUT",
      token: adminSession.token,
      body: { reviewerId: reviewer.id }
    })).status, 400);

    const reviewerPapers = await request("/api/papers", { token: reviewerSession.token });
    assert.equal(reviewerPapers.status, 200);
    assert.equal(reviewerPapers.body.data.length, 1);
    assert.equal(Object.hasOwn(reviewerPapers.body.data[0], "authorName"), false);
    assert.equal(Object.hasOwn(reviewerPapers.body.data[0], "reviewerIds"), false);
    const reviewerPaper = await request(`/api/papers/${paper._id}`, { token: reviewerSession.token });
    assert.equal(Object.hasOwn(reviewerPaper.body.data.paper, "authorId"), false);
    assert.equal((await fetch(`${baseUrl}/api/papers/${paper._id}/file/paper`, {
      headers: { Cookie: reviewerSession.token }
    })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/papers/${paper._id}/file/final`, {
      headers: { Cookie: reviewerSession.token }
    })).status, 403);

    const review = await request(`/api/papers/${paper._id}/review`, {
      method: "PUT",
      token: reviewerSession.token,
      body: { reviewComment: "Clear and useful contribution.", reviewRating: 4, reviewDecision: "accept" }
    });
    assert.equal(review.status, 200);
    const reviewerPapersAfterReview = await request("/api/papers", { token: reviewerSession.token });
    assert.equal(reviewerPapersAfterReview.body.data[0].reviewDecision, "accept");
    assert.equal((await request(`/api/papers/${paper._id}/review`, {
      method: "PUT",
      token: reviewerSession.token,
      body: { reviewComment: "Invalid rating", reviewRating: 8, reviewDecision: "accept" }
    })).status, 400);
    assert.equal((await request(`/api/reviews?paperId=${paper._id}`, {
      token: reviewerSession.token
    })).body.data.length, 1);
    assert.deepEqual((await request(`/api/reviews?paperId=${paper._id}`, {
      token: authorSession.token
    })).body.data, []);

    const dashboard = await request("/api/dashboard", { token: adminSession.token });
    assert.equal(dashboard.body.data.totalPapers, 1);
    assert.equal(dashboard.body.data.pending, 1);
    assert.equal(dashboard.body.data.users, 5);

    const prematureRevision = new FormData();
    prematureRevision.append("file", new Blob(["%PDF-1.4 premature"], { type: "application/pdf" }), "premature.pdf");
    assert.equal((await request(`/api/papers/${paper._id}/revision`, {
      method: "PUT",
      token: authorSession.token,
      body: prematureRevision
    })).status, 403);
    assert.deepEqual(
      (await fs.readdir(uploadDirectory)).filter(file => !preexistingUploads.has(file)),
      [paper.file]
    );

    const revisionDecision = await request(`/api/papers/${paper._id}/decision`, {
      method: "PUT",
      token: adminSession.token,
      body: { decision: "revision" }
    });
    assert.equal(revisionDecision.status, 200);
    assert.equal(revisionDecision.body.data.paper.status, "revision");
    const reviewsDuringRevision = await request(`/api/reviews?paperId=${paper._id}`, { token: authorSession.token });
    assert.equal(reviewsDuringRevision.body.data.length, 1);

    const originalSave = Paper.prototype.save;
    Paper.prototype.save = async function (...args) {
      if (String(this._id) === paper._id && this.status === "under_review" && this.file !== paper.file) {
        throw new Error("Simulated paper-save failure.");
      }
      return originalSave.apply(this, args);
    };
    let failedRevisionUpload;
    try {
      const failedRevision = new FormData();
      failedRevision.append("file", new Blob(["%PDF-1.4 failed save"], { type: "application/pdf" }), "failed-revision.pdf");
      failedRevisionUpload = await request(`/api/papers/${paper._id}/revision`, {
        method: "PUT",
        token: authorSession.token,
        body: failedRevision
      });
    } finally {
      Paper.prototype.save = originalSave;
    }
    assert.equal(failedRevisionUpload.status, 500);
    assert.equal(await Review.countDocuments({ paperId: paper._id }), 1);
    const unchangedPaper = await Paper.findById(paper._id);
    assert.equal(unchangedPaper.status, "revision");
    assert.equal(unchangedPaper.file, paper.file);
    assert.deepEqual(
      (await fs.readdir(uploadDirectory)).filter(file => !preexistingUploads.has(file)),
      [paper.file]
    );

    const revisedVersion = new FormData();
    revisedVersion.append("file", new Blob(["%PDF-1.4 revised"], { type: "application/pdf" }), "revised.pdf");
    const revisionUpload = await request(`/api/papers/${paper._id}/revision`, {
      method: "PUT",
      token: authorSession.token,
      body: revisedVersion
    });
    assert.equal(revisionUpload.status, 200);
    assert.equal(revisionUpload.body.data.status, "under_review");
    assert.notEqual(revisionUpload.body.data.file, paper.file);
    assert.equal(revisionUpload.body.data.finalFile, null);
    assert.deepEqual(revisionUpload.body.data.rebuttals, []);
    uploadedFiles.push(revisionUpload.body.data.file);
    assert.equal(await Review.countDocuments({ paperId: paper._id }), 0);
    await assert.rejects(fs.access(path.join(uploadDirectory, paper.file)), { code: "ENOENT" });
    const revisionNotifications = await Notification.find({
      message: `A revised manuscript has been submitted for: ${paper.title}`
    }).select("userId link");
    assert.equal(revisionNotifications.length, 3);
    assert.deepEqual(
      new Set(revisionNotifications.map(notification => notification.userId.toString())),
      new Set([admin._id.toString(), chair._id.toString(), reviewer.id])
    );
    assert.ok(revisionNotifications.every(notification => notification.link === `/pages/paper-detail.html?id=${paper._id}`));

    const reviewerPapersAfterRevision = await request("/api/papers", { token: reviewerSession.token });
    assert.equal(reviewerPapersAfterRevision.body.data[0].isReviewed, false);
    const reviewAfterRevision = await request(`/api/papers/${paper._id}/review`, {
      method: "PUT",
      token: reviewerSession.token,
      body: { reviewComment: "The revised manuscript addresses the feedback.", reviewRating: 5, reviewDecision: "accept" }
    });
    assert.equal(reviewAfterRevision.status, 200);
    const reviewerPapersAfterRevisionReview = await request("/api/papers", { token: reviewerSession.token });
    assert.equal(reviewerPapersAfterRevisionReview.body.data[0].reviewDecision, "accept");

    const decision = await request(`/api/papers/${paper._id}/decision`, {
      method: "PUT",
      token: adminSession.token,
      body: { decision: "accepted" }
    });
    assert.equal(decision.status, 200);
    assert.equal(decision.body.data.paper.status, "accepted");
    assert.equal(decision.body.data.stats.decisionSummary.revision, 0);

    const authorReviews = await request(`/api/reviews?paperId=${paper._id}`, { token: authorSession.token });
    assert.equal(authorReviews.body.data.length, 1);
    assert.equal(authorReviews.body.data[0].reviewerName, "Reviewer #1");
    assert.equal(Object.hasOwn(authorReviews.body.data[0], "reviewerId"), false);

    const finalVersion = new FormData();
    finalVersion.append("file", new Blob(["%PDF-1.4 final"], { type: "application/pdf" }), "final.pdf");
    const finalUpload = await request(`/api/papers/${paper._id}/final`, {
      method: "PUT",
      token: authorSession.token,
      body: finalVersion
    });
    assert.equal(finalUpload.status, 200);
    uploadedFiles.push(finalUpload.body.data.finalFile);
    assert.equal((await fetch(`${baseUrl}/api/papers/${paper._id}/file/final`, {
      headers: { Cookie: authorSession.token }
    })).status, 200);

    const schedule = await request(`/api/papers/${paper._id}/schedule`, {
      method: "PUT",
      token: adminSession.token,
      body: { date: "2027-06-11", time: "09:30", room: "Hall A" }
    });
    assert.equal(schedule.status, 200);
    assert.equal((await request("/api/schedule", { token: authorSession.token })).body.data.length, 1);

    const notifications = await request("/api/notifications", { token: authorSession.token });
    assert.ok(notifications.body.data.length > 0);
    const notificationId = notifications.body.data[0]._id;
    assert.equal((await request(`/api/notifications/${notificationId}/read`, {
      method: "PUT",
      token: authorSession.token
    })).status, 200);
    assert.equal((await request("/api/notifications", {
      method: "DELETE",
      token: authorSession.token
    })).status, 200);

    assert.equal((await request("/api/users", { token: adminSession.token })).status, 200);
    const createdUser = await request("/api/users", {
      method: "POST",
      token: adminSession.token,
      body: { name: "Managed Test User", email: "managed@example.test", password: "TestAccount123!", role: "author" }
    });
    assert.equal(createdUser.status, 201);
    const managedSession = await login("managed@example.test", "user");
    assert.equal((await request(`/api/users/${createdUser.body.data.id}/role`, {
      method: "PUT",
      token: adminSession.token,
      body: { role: "reviewer" }
    })).body.data.role, "reviewer");
    assert.equal((await request("/api/papers", {
      method: "POST",
      token: managedSession.token
    })).status, 403);
    assert.equal((await request(`/api/users/${createdUser.body.data.id}`, {
      method: "DELETE",
      token: adminSession.token
    })).status, 200);

    const otherAuthor = await register("other@example.test", "Other Author");
    const otherSession = await login(otherAuthor.email, "user");
    assert.equal((await request(`/api/papers/${paper._id}`, { token: otherSession.token })).status, 403);

    assert.equal((await request(`/api/conferences/${conference._id}`, {
      method: "DELETE",
      token: adminSession.token
    })).status, 400);
    assert.equal((await request(`/api/papers/${paper._id}`, {
      method: "DELETE",
      token: adminSession.token
    })).status, 200);
    assert.equal(await Review.countDocuments({ paperId: paper._id }), 0);
    for (const filename of uploadedFiles) {
      await assert.rejects(fs.access(path.join(uploadDirectory, filename)), { code: "ENOENT" });
    }
    assert.equal((await request(`/api/conferences/${conference._id}`, {
      method: "DELETE",
      token: adminSession.token
    })).status, 200);
    assert.equal((await request("/api/auth/register", {
      method: "POST",
      body: { email: "bad", name: "", password: "short" }
    })).status, 400);
    assert.equal(await Notification.countDocuments({ userId: author.id }), 0);

    assert.equal((await request("/api/auth/logout", {
      method: "POST",
      token: authorSession.token
    })).status, 200);
    assert.equal((await request("/api/dashboard")).status, 401);
  } finally {
    if (server) {
      await new Promise(resolve => server.close(resolve));
    }
    await Promise.all(uploadedFiles.map(file =>
      fs.rm(path.join(uploadDirectory, file), { force: true })
    ));
    await mongoose.disconnect();
    await database.stop();
  }
});
