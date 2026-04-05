const mongoose = require("mongoose");

const userSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: true,
      trim: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required: true,
      minlength: 6,
      select: false,
    },
    userType: {
      type: String,
      enum: ["student", "tutor", "admin", "subadmin"],
      default: "student",
    },
    baseUserType: {
      type: String,
      enum: ["student", "tutor", null],
      default: null,
    },
    isTutorVerified: {
      type: Boolean,
      default: false,
    },
    teacherProfile: {
      phone: {
        type: String,
        default: "",
        trim: true,
      },
      education: {
        type: String,
        default: "",
        trim: true,
      },
      location: {
        type: String,
        default: "",
        trim: true,
      },
      dateOfBirth: {
        type: Date,
        default: null,
      },
      gender: {
        type: String,
        default: "",
        trim: true,
      },
      age: {
        type: Number,
        default: 0,
        min: 0,
      },
      experience: {
        type: Number,
        default: 0,
        min: 0,
      },
      bio: {
        type: String,
        default: "",
        trim: true,
      },
      subjects: {
        type: [String],
        default: [],
      },
      photoPath: {
        type: String,
        default: "",
        trim: true,
      },
      certificateFilePaths: {
        type: [String],
        default: [],
      },
      isVerified: {
        type: Boolean,
        default: false,
      },
      isActive: {
        type: Boolean,
        default: false,
      },
      deactivationReason: {
        type: String,
        default: "",
        trim: true,
      },
      deactivatedAt: {
        type: Date,
        default: null,
      },
      deactivatedBy: {
        type: String,
        default: "",
        trim: true,
      },
    },
    profilePhotoPath: {
      type: String,
      default: "",
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

const User = mongoose.model("User", userSchema);
module.exports = User;
