const TutorVerification = require("../model/TutorVerificationModel");
const User = require("../model/userModel");
const MessageThread = require("../model/MessageThreadModel");
const fs = require("fs");
const path = require("path");

function resolveUploadFilePath(rawPath) {
  const value = String(rawPath || "").trim();
  if (!value) return null;

  if (path.isAbsolute(value)) {
    return value;
  }

  const fileName = value.split(/[\\/]/).pop();
  if (!fileName) return null;

  return path.join(__dirname, "..", "uploads", fileName);
}

function deleteFileIfExists(rawPath) {
  const filePath = resolveUploadFilePath(rawPath);
  if (!filePath) return;

  try {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch (_error) {
    // Ignore file deletion failures to avoid blocking database cleanup.
  }
}

async function listTeachersController(req, res) {
  try {
    const tutors = await User.find({
      userType: "tutor",
      "teacherProfile.isActive": true,
      "teacherProfile.isVerified": true,
    })
      .sort({ createdAt: -1 })
      .lean();

    const host = req.get("host");

    const response = tutors.map((user) => {
      let photoUrl = "";
      const profilePhotoPath = String(user.teacherProfile?.photoPath || user.profilePhotoPath || "");
      if (profilePhotoPath) {
        const filename = profilePhotoPath.split(/[\\/]/).pop();
        if (filename) {
          photoUrl = `${req.protocol}://${host}/uploads/${encodeURIComponent(filename)}`;
        }
      }

      return {
        id: String(user._id),
        userId: String(user._id),
        email: String(user.email || "").toLowerCase().trim(),
        name: user.fullName,
        education: String(user.teacherProfile?.education || ""),
        gender: String(user.teacherProfile?.gender || ""),
        age: Number(user.teacherProfile?.age || 0),
        experience: Number(user.teacherProfile?.experience || 0),
        bio: String(user.teacherProfile?.bio || ""),
        subjects: Array.isArray(user.teacherProfile?.subjects) ? user.teacherProfile.subjects : [],
        photoUrl,
      };
    });

    return res.status(200).json(response);
  } catch (error) {
    return res.status(500).json({ message: "Unable to fetch teachers" });
  }
}

async function removeTeacherController(req, res) {
  try {
    const reason = String(req.body.reason || "").trim();

    if (!reason) {
      return res.status(400).json({ message: "Removal reason is required." });
    }

    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: "Teacher not found." });
    }

    const teacherEmail = String(user.email || "").toLowerCase().trim();

    const applications = teacherEmail
      ? await TutorVerification.find({ email: teacherEmail }).sort({ createdAt: -1 })
      : [];

    if (applications.length > 0) {
      const latestApplication = applications[0];
      latestApplication.status = "removed";
      latestApplication.rejectionReason = reason;
      latestApplication.reviewedAt = new Date();
      await latestApplication.save();
    }

    await MessageThread.deleteMany({ tutor: user._id });

    deleteFileIfExists(user.teacherProfile?.photoPath);

    user.userType = "student";
    user.isTutorVerified = false;
    user.teacherProfile = {
      ...(user.teacherProfile || {}),
      isActive: false,
      isVerified: false,
      deactivationReason: reason,
      deactivatedAt: new Date(),
      deactivatedBy: "Admin",
    };
    await user.save();

    return res.status(200).json({
      message: "Teacher and related data removed successfully.",
      removalReason: reason,
    });
  } catch (error) {
    return res.status(500).json({ message: "Unable to remove teacher." });
  }
}

module.exports = {
  listTeachersController,
  removeTeacherController,
};
