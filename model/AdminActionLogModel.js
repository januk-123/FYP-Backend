const mongoose = require("mongoose");

const adminActionLogSchema = new mongoose.Schema(
  {
    actionType: {
      type: String,
      enum: ["subadmin_added", "subadmin_removed"],
      required: true,
    },
    actor: {
      userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
      },
      email: {
        type: String,
        required: true,
        trim: true,
        lowercase: true,
      },
      fullName: {
        type: String,
        required: true,
        trim: true,
      },
      userType: {
        type: String,
        enum: ["admin", "subadmin"],
        required: true,
      },
    },
    target: {
      userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
      },
      email: {
        type: String,
        required: true,
        trim: true,
        lowercase: true,
      },
      fullName: {
        type: String,
        required: true,
        trim: true,
      },
      previousRole: {
        type: String,
        enum: ["student", "tutor", "subadmin"],
        required: true,
      },
      nextRole: {
        type: String,
        enum: ["student", "tutor", "subadmin"],
        required: true,
      },
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model("AdminActionLog", adminActionLogSchema);
