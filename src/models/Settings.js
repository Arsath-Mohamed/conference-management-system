const mongoose = require("mongoose");

const settingsSchema = new mongoose.Schema({
  isConferenceAnnounced: {
    type: Boolean,
    default: false
  },
  name: {
    type: String,
    default: "Annual Conference",
    maxlength: 160
  },
  description: {
    type: String,
    default: "Welcome to our annual conference.",
    maxlength: 5000
  },
  submissionDeadline: {
    type: Date,
    default: null
  },
  eventDate: {
    type: Date,
    default: null
  },
  location: {
    type: String,
    default: "TBD",
    maxlength: 200
  }
});

module.exports = mongoose.model("Settings", settingsSchema);
