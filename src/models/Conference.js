const mongoose = require("mongoose");

const conferenceSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, required: true, maxlength: 5000 },
  topics: [{ type: String, maxlength: 80 }],
  startDate: { type: Date, required: true },
  endDate: {
    type: Date,
    required: true,
    validate: {
      validator(endDate) {
        return !this.startDate || endDate >= this.startDate;
      },
      message: "Conference end date cannot be before its start date."
    }
  },
  status: {
    type: String,
    enum: ["open", "closed", "finished"],
    default: "open"
  },
  createdAt: { type: Date, default: Date.now }
});

module.exports = mongoose.model("Conference", conferenceSchema);
