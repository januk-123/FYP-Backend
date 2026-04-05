const TutorVerification = require("../model/TutorVerificationModel");
const User = require("../model/userModel");
const MessageThread = require("../model/MessageThreadModel");

function normalizeEmail(value) {
  return String(value || "").toLowerCase().trim();
}

function parseDateOnly(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return null;
  return new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate()));
}

function dateToISODate(value) {
  if (!value) return "";
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toISOString().slice(0, 10);
}

function calculateAgeFromDob(dateOfBirth) {
  if (!dateOfBirth) return 0;
  const dob = new Date(dateOfBirth);
  if (Number.isNaN(dob.getTime())) return 0;

  const now = new Date();
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const monthDiff = now.getUTCMonth() - dob.getUTCMonth();
  const dayDiff = now.getUTCDate() - dob.getUTCDate();
  if (monthDiff < 0 || (monthDiff === 0 && dayDiff < 0)) {
    age -= 1;
  }
  return age >= 0 ? age : 0;
}

async function submitVerificationController(req, res) {
  try {
    const {
      fullName,
      email,
      phone,
      subject,
      experience,
      education,
      location,
      dateOfBirth,
      bio,
    } = req.body;

    if (!fullName || !email || !phone || !subject || !experience || !education || !location || !dateOfBirth) {
      return res.status(400).json({ message: "All required fields must be filled." });
    }

    if (!req.files || !req.files.citizenshipFile || !req.files.certificateFiles || !req.files.profilePhoto) {
      return res.status(400).json({ message: "Citizenship, certificate documents, and a profile photo are required." });
    }

    const citizenshipFilePath = req.files.citizenshipFile[0].path;
    const certificateFilePaths = req.files.certificateFiles.map((f) => f.path);
    const profilePhotoPath = req.files.profilePhoto[0].path;

    const parsedExperience = parseInt(experience, 10);
    if (isNaN(parsedExperience) || parsedExperience < 0) {
      return res.status(400).json({ message: "Experience must be a valid non-negative number." });
    }

    const parsedDob = parseDateOnly(dateOfBirth);
    if (!parsedDob) {
      return res.status(400).json({ message: "Date of birth is required and must be valid." });
    }

    const normalizedEmail = normalizeEmail(email);
    const user = await User.findOne({ email: normalizedEmail });

    if (user && (user.userType === "admin" || user.userType === "subadmin")) {
      return res.status(403).json({ message: "Admin and sub-admin accounts cannot apply to become tutors." });
    }

    // Save the verification application
    await TutorVerification.create({
      fullName: String(fullName).trim(),
      email: normalizedEmail,
      phone: String(phone).trim(),
      subject: String(subject).trim(),
      experience: parsedExperience,
      education: String(education).trim(),
      location: String(location ?? "").trim(),
      dateOfBirth: parsedDob,
      bio: String(bio ?? "").trim(),
      profilePhotoPath,
      citizenshipFilePath,
      certificateFilePaths,
      status: "pending",
    });

    // Update the teacher profile data in the User document
    const subjects = String(subject)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    if (user) {
      user.userType = "tutor";
      user.isTutorVerified = false;
      user.teacherProfile = {
        ...(user.teacherProfile || {}),
        phone: String(phone).trim(),
        education: String(education).trim(),
        location: String(location ?? "").trim(),
        dateOfBirth: parsedDob,
        age: calculateAgeFromDob(parsedDob),
        experience: parsedExperience,
        bio: String(bio ?? "").trim(),
        subjects,
        photoPath: profilePhotoPath,
        certificateFilePaths,
        isVerified: false,
        isActive: true,
      };
      await user.save();
    }

    return res.status(201).json({
      message: "Verification submitted successfully! We will review your documents within 48 hours.",
    });
  } catch (error) {
    console.error("Verification submission error:", error);
    return res.status(500).json({ message: "Unable to submit verification. Please try again." });
  }
}

async function getSelfTutorProfileController(req, res) {
  try {
    const normalizedEmail = normalizeEmail(req.query.email);
    if (!normalizedEmail) {
      return res.status(400).json({ message: "Email is required." });
    }

    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    if (user.userType !== "tutor") {
      return res.status(403).json({ message: "Only tutor accounts can access this profile." });
    }

    const latestApplication = await TutorVerification.findOne({ email: normalizedEmail }).sort({ createdAt: -1 }).lean();
    const teacherProfile = user.teacherProfile || {};

    const phone = String(teacherProfile.phone || latestApplication?.phone || "");
    const location = String(teacherProfile.location || latestApplication?.location || "");
    const subject = String((teacherProfile.subjects || []).join(", ") || latestApplication?.subject || "");
    const education = String(teacherProfile.education || latestApplication?.education || "");
    const experience = Number(teacherProfile.experience ?? latestApplication?.experience ?? 0);
    const bio = String(teacherProfile.bio || latestApplication?.bio || "");
    const dateOfBirth = teacherProfile.dateOfBirth || latestApplication?.dateOfBirth || null;
    const certificateFilePaths = Array.isArray(teacherProfile.certificateFilePaths) && teacherProfile.certificateFilePaths.length > 0
      ? teacherProfile.certificateFilePaths
      : Array.isArray(latestApplication?.certificateFilePaths)
        ? latestApplication.certificateFilePaths
        : [];

    return res.status(200).json({
      fullName: user.fullName,
      phone,
      subject,
      experience: experience > 0 ? String(experience) : "",
      education,
      location,
      dateOfBirth: dateToISODate(dateOfBirth),
      bio,
      certificateFilePaths,
      isTeacherActive: Boolean(teacherProfile.isActive),
      hasPendingApproval: latestApplication?.status === "pending",
      isProfileComplete: Boolean(phone && subject && education && location && dateOfBirth),
    });
  } catch (error) {
    return res.status(500).json({ message: "Unable to fetch tutor profile details." });
  }
}

async function updateSelfTutorProfileController(req, res) {
  try {
    const normalizedEmail = normalizeEmail(req.body.email);
    if (!normalizedEmail) {
      return res.status(400).json({ message: "Email is required." });
    }

    const user = await User.findOne({ email: normalizedEmail });
    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    if (user.userType !== "tutor") {
      return res.status(403).json({ message: "Only tutor accounts can edit tutor profile details." });
    }

    const teacherProfile = user.teacherProfile || {};
    if (!teacherProfile.isActive) {
      return res.status(404).json({ message: "No active teacher profile found for this account." });
    }

    const certificateFilePaths = (req.files?.certificateFiles || []).map((f) => f.path);
    const profilePhotoPath = req.files?.profilePhoto?.[0]?.path || "";

    const normalizedSubject = String(req.body.subject || "").trim();
    const parsedExperience = parseInt(String(req.body.experience || ""), 10);
    const normalizedEducation = String(req.body.education || "").trim();
    const normalizedPhone = String(req.body.phone || "").trim();
    const normalizedLocation = String(req.body.location || "").trim();
    const normalizedBio = String(req.body.bio || "").trim();
    const parsedDob = parseDateOnly(req.body.dateOfBirth);

    if (!normalizedPhone || !normalizedSubject || !normalizedEducation || !normalizedLocation || !parsedDob) {
      return res.status(400).json({ message: "Phone, subject, education, location, and date of birth are required." });
    }

    if (Number.isNaN(parsedExperience) || parsedExperience < 0) {
      return res.status(400).json({ message: "Experience must be a valid non-negative number." });
    }

    const nextSubjects = normalizedSubject
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const currentSubjectsNormalized = (teacherProfile.subjects || []).map((s) => String(s).trim().toLowerCase()).join("|");
    const nextSubjectsNormalized = nextSubjects.map((s) => s.toLowerCase()).join("|");

    const nonPhotoChanged =
      String(teacherProfile.phone || "") !== normalizedPhone ||
      String(teacherProfile.education || "") !== normalizedEducation ||
      Number(teacherProfile.experience || 0) !== parsedExperience ||
      String(teacherProfile.location || "") !== normalizedLocation ||
      String(teacherProfile.bio || "") !== normalizedBio ||
      currentSubjectsNormalized !== nextSubjectsNormalized ||
      dateToISODate(teacherProfile.dateOfBirth) !== dateToISODate(parsedDob);

    const nextTeacherProfile = {
      ...teacherProfile,
      phone: normalizedPhone,
      education: normalizedEducation,
      location: normalizedLocation,
      dateOfBirth: parsedDob,
      age: calculateAgeFromDob(parsedDob),
      experience: parsedExperience,
      bio: normalizedBio,
      subjects: nextSubjects,
      certificateFilePaths: [...(teacherProfile.certificateFilePaths || []), ...certificateFilePaths],
      isActive: true,
      isVerified: nonPhotoChanged ? false : Boolean(teacherProfile.isVerified),
    };

    if (profilePhotoPath) {
      nextTeacherProfile.photoPath = profilePhotoPath;
    }

    if (nonPhotoChanged) {
      await TutorVerification.create({
        fullName: user.fullName,
        email: normalizedEmail,
        phone: normalizedPhone,
        subject: normalizedSubject,
        experience: parsedExperience,
        education: normalizedEducation,
        location: normalizedLocation,
        dateOfBirth: parsedDob,
        bio: normalizedBio,
        profilePhotoPath: profilePhotoPath || teacherProfile.photoPath || "",
        citizenshipFilePath: "",
        certificateFilePaths,
        status: "pending",
      });

      user.isTutorVerified = false;
    }

    user.teacherProfile = nextTeacherProfile;
    await user.save();

    return res.status(200).json({
      message: nonPhotoChanged
        ? "Profile updates submitted. Admin approval is required for detail changes."
        : "Profile updated successfully.",
      requiresAdminApproval: nonPhotoChanged,
      certificatesAdded: certificateFilePaths.length,
      photoUpdated: Boolean(profilePhotoPath),
    });
  } catch (error) {
    return res.status(500).json({ message: "Unable to update tutor profile details." });
  }
}

async function listVerificationsController(req, res) {
  try {
    const { status } = req.query;
    const filter = {};
    if (status && ["pending", "approved", "rejected", "removed"].includes(status)) {
      filter.status = status;
    }

    const applications = await TutorVerification.find(filter).sort({ createdAt: -1 });

    const response = applications.map((app) => ({
      id: String(app._id),
      fullName: app.fullName,
      email: app.email,
      phone: app.phone,
      subject: app.subject,
      experience: app.experience,
      education: app.education,
      location: app.location,
      dateOfBirth: app.dateOfBirth,
      bio: app.bio,
      citizenshipFilePath: app.citizenshipFilePath,
      certificateFilePaths: app.certificateFilePaths,
      status: app.status,
      rejectionReason: app.rejectionReason,
      reviewedAt: app.reviewedAt,
      submittedAt: app.createdAt,
    }));

    return res.status(200).json(response);
  } catch (error) {
    console.error("List verifications error:", error);
    return res.status(500).json({ message: "Unable to fetch verification applications." });
  }
}

async function reviewVerificationController(req, res) {
  try {
    const { id } = req.params;
    const { action, rejectionReason } = req.body;

    if (!action || !["approve", "reject"].includes(action)) {
      return res.status(400).json({ message: "Action must be 'approve' or 'reject'." });
    }

    if (action === "reject" && (!rejectionReason || String(rejectionReason).trim() === "")) {
      return res.status(400).json({ message: "A rejection reason is required when rejecting an application." });
    }

    const application = await TutorVerification.findById(id);
    if (!application) {
      return res.status(404).json({ message: "Application not found." });
    }

    const newStatus = action === "approve" ? "approved" : "rejected";
    application.status = newStatus;
    application.rejectionReason = action === "reject" ? String(rejectionReason).trim() : "";
    application.reviewedAt = new Date();
    await application.save();

    // Update Teacher record based on the decision
    if (action === "approve") {
      const subjects = String(application.subject)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const user = await User.findOne({ email: application.email });
      if (user) {
        if (user.userType === "student") {
          // Clear student-side chat data when account is promoted to tutor.
          await MessageThread.deleteMany({ student: user._id });
        }

        user.userType = "tutor";
        user.isTutorVerified = true;
        user.teacherProfile = {
          ...(user.teacherProfile || {}),
          phone: application.phone,
          education: application.education,
          location: application.location,
          dateOfBirth: application.dateOfBirth || null,
          age: calculateAgeFromDob(application.dateOfBirth),
          experience: application.experience,
          bio: application.bio,
          subjects,
          photoPath: application.profilePhotoPath || "",
          certificateFilePaths: application.certificateFilePaths || [],
          isVerified: true,
          isActive: true,
        };
        await user.save();
      } else {
        // Leave approved verification as-is when no user exists (legacy data case).
      }
    } else if (action === "reject") {
      const user = await User.findOne({ email: application.email });
      if (user) {
        user.isTutorVerified = false;
        user.teacherProfile = {
          ...(user.teacherProfile || {}),
          isVerified: false,
        };
        await user.save();
      }
    }

    return res.status(200).json({
      message: `Application has been ${newStatus}.`,
    });
  } catch (error) {
    console.error("Review verification error:", error);
    return res.status(500).json({ message: "Unable to process review." });
  }
}

module.exports = {
  submitVerificationController,
  getSelfTutorProfileController,
  updateSelfTutorProfileController,
  listVerificationsController,
  reviewVerificationController,
};
