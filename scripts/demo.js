const crypto = require("crypto");
const { once } = require("events");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server-core");

const demoPassword = "ConferenceDemo123!";
const demoUsers = [
  { name: "Demo Organizer", email: "admin@conference.local", role: "admin" },
  { name: "Demo Author", email: "author@conference.local", role: "author" },
  { name: "Demo Reviewer", email: "reviewer@conference.local", role: "reviewer" },
  { name: "Demo Chair", email: "chair@conference.local", role: "chair" }
];

async function seedDemoData() {
  const User = require("../src/models/User");
  const Conference = require("../src/models/Conference");
  const Paper = require("../src/models/Paper");

  const password = await bcrypt.hash(demoPassword, 10);
  const users = await Promise.all(demoUsers.map(user =>
    User.create({ ...user, password })
  ));
  const conference = await Conference.create({
    name: "Northstar Research Conference",
    description: "A sample event for exploring submissions, peer review, and scheduling.",
    topics: ["Applied research", "Emerging technology", "Public policy"],
    startDate: new Date("2027-06-10"),
    endDate: new Date("2027-06-12"),
    status: "open"
  });
  await Paper.create({
    title: "Building a more accessible research workflow",
    abstract: "This sample submission demonstrates the end-to-end review process in the local demo environment.",
    authorId: users[1]._id.toString(),
    authorName: users[1].name,
    conferenceId: conference._id,
    topics: ["Applied research"],
    reviewerIds: [users[2]._id],
    status: "under_review"
  });

  return users;
}

async function startDemo() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("The in-memory demo server cannot be started in production.");
  }

  const database = await MongoMemoryServer.create();
  process.env.MONGO_URI = database.getUri("conference_demo");
  process.env.JWT_SECRET = crypto.randomBytes(32).toString("hex");

  try {
    await mongoose.connect(process.env.MONGO_URI);
    await seedDemoData();
    const { startServer } = require("../server");
    const port = Number(process.env.PORT || 5000);
    const server = startServer(port, "127.0.0.1");
    await once(server, "listening");

    console.log(`Demo workspace: http://127.0.0.1:${server.address().port}`);
    console.log("Demo accounts (local-only; data resets when this process stops):");
    for (const user of demoUsers) {
      console.log(`  ${user.role}: ${user.email} / ${demoPassword}`);
    }
    console.log("Press Ctrl+C to stop the demo.");

    const shutdown = async () => {
      server.close();
      await mongoose.disconnect();
      await database.stop();
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  } catch (error) {
    await mongoose.disconnect();
    await database.stop();
    throw error;
  }
}

startDemo().catch(error => {
  console.error(`[DEMO] Could not start demo workspace: ${error.message}`);
  process.exitCode = 1;
});
