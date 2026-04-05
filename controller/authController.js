const User = require("../model/userModel");
const SignupVerification = require("../model/SignupVerificationModel");
const TutorVerification = require("../model/TutorVerificationModel");
const MessageThread = require("../model/MessageThreadModel");
const AdminActionLog = require("../model/AdminActionLogModel");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { sendLoginNotification, sendSignupOtpCode } = require("../utils/mailer");

const SIGNUP_OTP_TTL_SECONDS = 10 * 60;
const SIGNUP_OTP_TTL_MS = SIGNUP_OTP_TTL_SECONDS * 1000;
const SIGNUP_RESEND_BLOCK_MS = 60 * 1000;
const SIGNUP_OTP_LENGTH = 6;
const SIGNUP_MAX_VERIFY_ATTEMPTS = 5;

function isDevOtpFallbackEnabled() {
  const allowFallback = String(process.env.ALLOW_DEV_OTP_FALLBACK || "").toLowerCase().trim();
  const nodeEnv = String(process.env.NODE_ENV || "").toLowerCase().trim();

  if (nodeEnv === "production") {
    return allowFallback === "true" || allowFallback === "1" || allowFallback === "yes";
  }

  if (!allowFallback) {
    // In development, default to safe fallback so SMTP issues do not block signup testing.
    return true;
  }

  return !(allowFallback === "false" || allowFallback === "0" || allowFallback === "no");
}

function normalizeEmail(value) {
  return String(value || "").toLowerCase().trim();
}

function isDuplicateEmailError(error) {
  return Boolean(error && error.code === 11000 && error.keyPattern && error.keyPattern.email);
}

function generateOtpCode() {
  return crypto.randomInt(0, 10 ** SIGNUP_OTP_LENGTH).toString().padStart(SIGNUP_OTP_LENGTH, "0");
}

function hashOtpCode(value) {
  return crypto.createHash("sha256").update(String(value)).digest("hex");
}

function sendVerificationResponse(req, res, statusCode, message) {
  if (req.method === "GET") {
    const success = statusCode >= 200 && statusCode < 300;
    const heading = success ? "Email verified" : "Verification failed";
    const accent = success ? "#16a34a" : "#dc2626";
    return res
      .status(statusCode)
      .type("html")
      .send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${heading}</title>
  </head>
  <body style="margin:0;background:#f8fafc;font-family:Arial,sans-serif;display:grid;place-items:center;min-height:100vh;padding:24px;">
    <div style="max-width:560px;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:28px;box-shadow:0 8px 22px rgba(15,23,42,.08)">
      <h1 style="margin:0 0 12px;color:${accent};font-size:24px;">${heading}</h1>
      <p style="margin:0;color:#334155;line-height:1.6;">${message}</p>
      <p style="margin:18px 0 0;color:#64748b;font-size:14px;">You can now return to TutorLink and continue.</p>
    </div>
  </body>
</html>`);
  }

  return res.status(statusCode).json({ message });
}

function resolveUploadFilePath(rawPath) {
  const value = String(rawPath || "").trim();
  if (!value) return null;

  if (path.isAbsolute(value)) return value;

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
    // Ignore filesystem failures to avoid blocking account deletion.
  }
}

async function signupController(req, res) {
  try {
    const { fullName, email, password } = req.body;

    if (!fullName || !email || !password) {
      return res.status(400).json({ message: "All fields are required" });
    }

    const normalizedEmail = normalizeEmail(email);
    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      return res.status(400).json({ message: "User with this email already exists" });
    }

    const normalizedName = String(fullName).trim();
    const normalizedPassword = String(password);
    if (normalizedPassword.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters" });
    }

    const now = Date.now();
    const existingVerification = await SignupVerification.findOne({ email: normalizedEmail })
      .select("+password +codeHash");

    if (
      existingVerification &&
      existingVerification.resendBlockedUntil &&
      new Date(existingVerification.resendBlockedUntil).getTime() > now
    ) {
      const waitSeconds = Math.ceil((new Date(existingVerification.resendBlockedUntil).getTime() - now) / 1000);
      return res.status(429).json({ message: `Please wait ${waitSeconds}s before requesting a new verification email.` });
    }

    const otpCode = generateOtpCode();
    const otpHash = hashOtpCode(otpCode);

    await SignupVerification.findOneAndUpdate(
      { email: normalizedEmail },
      {
        $set: {
          fullName: normalizedName,
          password: normalizedPassword,
          codeHash: otpHash,
          expiresAt: new Date(now + SIGNUP_OTP_TTL_MS),
          attempts: 0,
          resendBlockedUntil: new Date(now + SIGNUP_RESEND_BLOCK_MS),
        },
      },
      { upsert: true, setDefaultsOnInsert: true }
    );

    let devOtp = null;

    try {
      await sendSignupOtpCode(normalizedEmail, normalizedName, otpCode, Math.floor(SIGNUP_OTP_TTL_SECONDS / 60));
    } catch (mailError) {
      console.error("[mailer] Failed to send signup verification email:", mailError?.message || mailError);

      if (isDevOtpFallbackEnabled()) {
        console.info(`[DEV_SIGNUP_OTP] Verification OTP for ${normalizedEmail}: ${otpCode}`);
        devOtp = otpCode;
      } else {
        await SignupVerification.deleteOne({ email: normalizedEmail });
        return res.status(503).json({
          message:
            mailError instanceof Error
              ? `Unable to send verification email. ${mailError.message}`
              : "Unable to send verification email right now. Please try again later.",
        });
      }
    }

    return res.status(200).json(
      devOtp
        ? {
            message: "OTP sent. SMTP is unavailable in development, so a debug OTP is included.",
            debugOtp: devOtp,
          }
        : {
            message: "A 6-digit OTP was sent to your email. Enter it to complete signup.",
          }
    );
  } catch (error) {
    console.error("[auth/signup] Failed to start signup:", error?.message || error);
    if (isDuplicateEmailError(error)) {
      return res.status(400).json({ message: "User with this email already exists" });
    }
    return res.status(500).json({ message: "Unable to start signup" });
  }
}

async function verifySignupCodeController(req, res) {
  try {
    const email = normalizeEmail(req.body?.email || req.query?.email);
    const code = String(req.body?.otp || req.body?.code || req.query?.otp || req.query?.code || "").trim();

    if (!email || !code) {
      return sendVerificationResponse(req, res, 400, "Email and 6-digit OTP are required.");
    }

    if (!/^\d{6}$/.test(code)) {
      return sendVerificationResponse(req, res, 400, "OTP must be exactly 6 digits.");
    }

    const existingUser = await User.findOne({ email });
    if (existingUser) {
      await SignupVerification.deleteOne({ email });
      return sendVerificationResponse(req, res, 400, "User with this email already exists.");
    }

    const verification = await SignupVerification.findOne({ email }).select("+password +codeHash");
    if (!verification) {
      return sendVerificationResponse(req, res, 400, "No signup verification request found for this email.");
    }

    if (new Date(verification.expiresAt).getTime() < Date.now()) {
      await SignupVerification.deleteOne({ email });
      return sendVerificationResponse(req, res, 400, "OTP has expired. Please request a new code.");
    }

    const submittedHash = hashOtpCode(code);
    if (submittedHash !== verification.codeHash) {
      const nextAttempts = Number(verification.attempts || 0) + 1;
      if (nextAttempts >= SIGNUP_MAX_VERIFY_ATTEMPTS) {
        await SignupVerification.deleteOne({ email });
        return sendVerificationResponse(req, res, 400, "Too many incorrect OTP attempts. Please request a new code.");
      }

      await SignupVerification.updateOne(
        { email },
        {
          $set: { attempts: nextAttempts },
        }
      );
      return sendVerificationResponse(req, res, 400, "Invalid OTP code.");
    }

    await User.create({
      fullName: String(verification.fullName).trim(),
      email,
      password: String(verification.password),
      userType: "student",
    });

    await SignupVerification.deleteOne({ email });

    return sendVerificationResponse(req, res, 201, "Account created successfully. You can now log in.");
  } catch (error) {
    console.error("[auth/signup/verify] Failed to verify OTP:", error?.message || error);
    if (isDuplicateEmailError(error)) {
      return sendVerificationResponse(req, res, 400, "User with this email already exists.");
    }
    return sendVerificationResponse(req, res, 500, "Unable to verify OTP.");
  }
}

async function loginController(req, res) {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: "All fields are required" });
    }

    const normalizedEmail = normalizeEmail(email);
    const user = await User.findOne({ email: normalizedEmail }).select("+password");

    if (!user) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    if (user.password !== String(password)) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    // Send login notification email (non-blocking — don't fail login if this errors)
    sendLoginNotification(user.email, user.fullName).catch((err) =>
      console.error("[mailer] Failed to send login notification:", err.message)
    );

    return res.status(200).json({
      message: "Login successful",
      user: {
        fullName: user.fullName,
        email: user.email,
        userType: user.userType,
      },
    });
  } catch (error) {
    return res.status(500).json({ message: "Unable to login" });
  }
}

async function getProfileController(req, res) {
  try {
    const email = normalizeEmail(req.query.email);
    if (!email) return res.status(400).json({ message: "Email is required." });

    const user = await User.findOne({ email });
    if (!user) return res.status(404).json({ message: "User not found." });

    const host = req.get("host");
    const photoFilename = String(user.profilePhotoPath || "").split(/[\\/]/).pop();
    const photoUrl = photoFilename ? `${req.protocol}://${host}/uploads/${encodeURIComponent(photoFilename)}` : "";

    return res.status(200).json({
      fullName: user.fullName,
      email: user.email,
      userType: user.userType,
      createdAt: user.createdAt,
      photoUrl,
    });
  } catch (error) {
    return res.status(500).json({ message: "Unable to fetch profile." });
  }
}

async function updateProfileController(req, res) {
  try {
    const { currentEmail, currentPassword, newPassword } = req.body;
    if (!currentEmail) return res.status(400).json({ message: "currentEmail is required." });

    const normalizedEmail = normalizeEmail(currentEmail);
    const user = await User.findOne({ email: normalizedEmail }).select("+password");
    if (!user) return res.status(404).json({ message: "User not found." });

    const updates = {};

    if (newPassword) {
      if (!currentPassword) {
        return res.status(400).json({ message: "Current password is required to set a new password." });
      }
      if (user.password !== String(currentPassword)) {
        return res.status(400).json({ message: "Current password is incorrect." });
      }
      if (String(newPassword).length < 6) {
        return res.status(400).json({ message: "New password must be at least 6 characters." });
      }
      updates.password = String(newPassword);
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: "Nothing to update." });
    }

    const updated = await User.findOneAndUpdate(
      { email: normalizedEmail },
      { $set: updates },
      { new: true }
    );

    return res.status(200).json({
      message: "Profile updated successfully.",
      user: {
        fullName: updated.fullName,
        email: updated.email,
        userType: updated.userType,
      },
    });
  } catch (error) {
    return res.status(500).json({ message: "Unable to update profile." });
  }
}

async function updateProfilePhotoController(req, res) {
  try {
    if (!req.file) {
      return res.status(400).json({ message: "No photo file uploaded." });
    }

    const email = normalizeEmail(req.body.email);
    if (!email) {
      return res.status(400).json({ message: "email is required." });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    const photoPath = "uploads/" + req.file.filename;

    await User.findByIdAndUpdate(user._id, {
      $set: { profilePhotoPath: photoPath },
    });

    await User.findByIdAndUpdate(user._id, {
      $set: {
        "teacherProfile.photoPath": photoPath,
      },
    });

    const host = req.get("host");
    const photoUrl = `${req.protocol}://${host}/uploads/${encodeURIComponent(req.file.filename)}`;
    return res.status(200).json({ message: "Profile photo updated successfully.", photoUrl });
  } catch (error) {
    return res.status(500).json({ message: "Unable to update profile photo." });
  }
}

async function deleteAccountController(req, res) {
  try {
    const { currentEmail, currentPassword, confirmDelete } = req.body;

    if (!currentEmail || !currentPassword) {
      return res.status(400).json({ message: "currentEmail and currentPassword are required." });
    }

    if (String(confirmDelete || "").trim().toUpperCase() !== "DELETE") {
      return res.status(400).json({ message: "Please type DELETE to confirm permanent deletion." });
    }

    const normalizedEmail = normalizeEmail(currentEmail);
    const user = await User.findOne({ email: normalizedEmail }).select("+password");
    if (!user) {
      return res.status(404).json({ message: "User not found." });
    }

    if (user.password !== String(currentPassword)) {
      return res.status(400).json({ message: "Current password is incorrect." });
    }

    if (user.userType === "admin") {
      const adminCount = await User.countDocuments({ userType: "admin" });
      if (adminCount <= 1) {
        return res.status(400).json({ message: "Cannot delete the last admin account." });
      }
    }

    const userId = user._id;
    const verifications = await TutorVerification.find({ email: normalizedEmail }).lean();

    const filesToDelete = new Set();
    if (user.profilePhotoPath) filesToDelete.add(user.profilePhotoPath);
    if (user.teacherProfile?.photoPath) filesToDelete.add(user.teacherProfile.photoPath);
    (user.teacherProfile?.certificateFilePaths || []).forEach((filePath) => filesToDelete.add(filePath));
    verifications.forEach((verification) => {
      if (verification.profilePhotoPath) filesToDelete.add(verification.profilePhotoPath);
      if (verification.citizenshipFilePath) filesToDelete.add(verification.citizenshipFilePath);
      (verification.certificateFilePaths || []).forEach((filePath) => filesToDelete.add(filePath));
    });

    await MessageThread.deleteMany({
      $or: [{ student: userId }, { tutor: userId }],
    });
    await AdminActionLog.deleteMany({
      $or: [{ "actor.userId": userId }, { "target.userId": userId }],
    });
    await TutorVerification.deleteMany({ email: normalizedEmail });
    await User.deleteOne({ _id: userId });

    Array.from(filesToDelete).forEach((filePath) => {
      deleteFileIfExists(filePath);
    });

    return res.status(200).json({ message: "Account deleted permanently." });
  } catch (_error) {
    return res.status(500).json({ message: "Unable to delete account." });
  }
}

async function bootstrapAdminController(req, res) {
  try {
    const { fullName, email, password, bootstrapKey } = req.body;

    const expectedBootstrapKey = String(process.env.ADMIN_BOOTSTRAP_KEY || "").trim();
    if (!expectedBootstrapKey) {
      return res.status(503).json({ message: "Admin bootstrap is not configured on server." });
    }

    if (String(bootstrapKey || "").trim() !== expectedBootstrapKey) {
      return res.status(403).json({ message: "Invalid admin bootstrap key." });
    }

    if (!fullName || !email || !password) {
      return res.status(400).json({ message: "fullName, email and password are required." });
    }

    if (String(password).length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters." });
    }

    const normalizedEmail = normalizeEmail(email);
    const normalizedName = String(fullName).trim();

    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      if (existing.userType !== "admin") {
        existing.userType = "admin";
      }
      existing.fullName = normalizedName;
      existing.password = String(password);
      await existing.save();

      return res.status(200).json({
        message: "Existing user promoted to admin successfully.",
        user: {
          fullName: existing.fullName,
          email: existing.email,
          userType: existing.userType,
        },
      });
    }

    const admin = await User.create({
      fullName: normalizedName,
      email: normalizedEmail,
      password: String(password),
      userType: "admin",
    });

    return res.status(201).json({
      message: "Admin account created successfully.",
      user: {
        fullName: admin.fullName,
        email: admin.email,
        userType: admin.userType,
      },
    });
  } catch (error) {
    return res.status(500).json({ message: "Unable to create admin account." });
  }
}

module.exports = {
  signupController,
  verifySignupCodeController,
  loginController,
  bootstrapAdminController,
  getProfileController,
  updateProfileController,
  updateProfilePhotoController,
  deleteAccountController,
};
