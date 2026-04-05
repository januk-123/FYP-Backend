const User = require("../model/userModel");
const Teacher = require("../model/TeacherModel");
const MessageThread = require("../model/MessageThreadModel");

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function getRolePriority(userType) {
  if (userType === "admin") return 4;
  if (userType === "subadmin") return 3;
  if (userType === "tutor") return 2;
  return 1;
}

function pickPrimaryUser(users) {
  return [...users].sort((a, b) => {
    const roleDelta = getRolePriority(b.userType) - getRolePriority(a.userType);
    if (roleDelta !== 0) return roleDelta;

    const verifiedDelta = Number(Boolean(b.isTutorVerified)) - Number(Boolean(a.isTutorVerified));
    if (verifiedDelta !== 0) return verifiedDelta;

    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  })[0];
}

async function mergeThreadUsers(duplicateUserId, primaryUserId) {
  const threads = await MessageThread.find({
    $or: [{ student: duplicateUserId }, { tutor: duplicateUserId }],
  });

  for (const thread of threads) {
    const newStudentId = String(thread.student) === String(duplicateUserId) ? primaryUserId : thread.student;
    const newTutorId = String(thread.tutor) === String(duplicateUserId) ? primaryUserId : thread.tutor;

    if (String(newStudentId) === String(newTutorId)) {
      await MessageThread.deleteOne({ _id: thread._id });
      continue;
    }

    const existing = await MessageThread.findOne({
      _id: { $ne: thread._id },
      student: newStudentId,
      tutor: newTutorId,
    });

    if (existing) {
      const mergedMessages = [...(existing.messages || []), ...(thread.messages || [])].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );

      const mergedLastMessageAt = new Date(
        Math.max(
          new Date(existing.lastMessageAt || 0).getTime(),
          new Date(thread.lastMessageAt || 0).getTime()
        )
      );

      existing.messages = mergedMessages;
      existing.lastMessageAt = mergedLastMessageAt;
      await existing.save();

      await MessageThread.deleteOne({ _id: thread._id });
      continue;
    }

    thread.student = newStudentId;
    thread.tutor = newTutorId;
    await thread.save();
  }
}

async function normalizeAndDeduplicateUsersByEmail() {
  const allUsers = await User.find({}).select("_id email fullName userType isTutorVerified createdAt updatedAt").lean();
  const usersWithEmail = allUsers.filter((user) => normalizeEmail(user.email));

  for (const user of usersWithEmail) {
    const normalized = normalizeEmail(user.email);
    if (normalized !== user.email) {
      await User.updateOne({ _id: user._id }, { $set: { email: normalized } });
    }
  }

  const normalizedUsers = await User.find({}).select("_id email fullName userType isTutorVerified createdAt updatedAt").lean();
  const groupedByEmail = normalizedUsers.reduce((acc, user) => {
    const email = normalizeEmail(user.email);
    if (!email) return acc;
    if (!acc[email]) acc[email] = [];
    acc[email].push(user);
    return acc;
  }, {});

  let removedCount = 0;

  for (const email of Object.keys(groupedByEmail)) {
    const group = groupedByEmail[email];
    if (group.length <= 1) continue;

    const primaryUser = pickPrimaryUser(group);
    const duplicateUsers = group.filter((user) => String(user._id) !== String(primaryUser._id));

    for (const duplicateUser of duplicateUsers) {
      await mergeThreadUsers(duplicateUser._id, primaryUser._id);
      await User.deleteOne({ _id: duplicateUser._id });
      removedCount += 1;
    }
  }

  try {
    await User.collection.createIndex({ email: 1 }, { unique: true, name: "uniq_user_email" });
  } catch (error) {
    // If an equivalent email index already exists with another name, continue startup.
    const code = Number(error?.code || 0);
    const name = String(error?.codeName || "");
    if (code !== 85 && name !== "IndexOptionsConflict") {
      throw error;
    }
  }

  return { removedCount };
}

async function synchronizeTutorRolesWithTeachers() {
  const activeTeachers = await User.find({ "teacherProfile.isActive": true })
    .select("_id userType isTutorVerified teacherProfile")
    .lean();
  let updatedUsersCount = 0;

  for (const teacherUser of activeTeachers) {
    const user = await User.findById(teacherUser._id);
    if (!user) continue;

    let changed = false;
    if (user.userType !== "tutor") {
      user.userType = "tutor";
      changed = true;
    }

    const shouldBeVerified = Boolean(user.teacherProfile?.isVerified);
    if (Boolean(user.isTutorVerified) !== shouldBeVerified) {
      user.isTutorVerified = shouldBeVerified;
      changed = true;
    }

    if (changed) {
      await user.save();
      updatedUsersCount += 1;
    }
  }

  return { updatedUsersCount };
}

async function reconcileUserRoleByEmail(email) {
  const normalized = normalizeEmail(email);
  if (!normalized) return { updated: false, reason: "invalid-email" };

  const user = await User.findOne({ email: normalized });
  if (!user) return { updated: false, reason: "user-not-found" };

  const teacherProfile = user.teacherProfile || null;
  if (!teacherProfile || !teacherProfile.isActive) return { updated: false, reason: "teacher-not-found" };

  let changed = false;
  if (user.userType !== "tutor") {
    user.userType = "tutor";
    changed = true;
  }

  const shouldBeVerified = Boolean(teacherProfile.isVerified);
  if (Boolean(user.isTutorVerified) !== shouldBeVerified) {
    user.isTutorVerified = shouldBeVerified;
    changed = true;
  }

  if (changed) {
    await user.save();
  }

  return { updated: changed, reason: changed ? "updated" : "already-consistent" };
}

async function migrateTeacherCollectionIntoUsers() {
  const teachers = await Teacher.find({}).lean();
  let migratedCount = 0;

  for (const teacher of teachers) {
    let user = null;
    if (teacher.user) {
      user = await User.findById(teacher.user);
    }

    if (!user && teacher.email) {
      user = await User.findOne({ email: normalizeEmail(teacher.email) });
    }

    if (!user) continue;

    user.userType = "tutor";
    user.isTutorVerified = Boolean(teacher.isVerified);
    user.teacherProfile = {
      phone: String(teacher.phone || ""),
      education: String(teacher.education || ""),
      location: String(teacher.location || ""),
      dateOfBirth: teacher.dateOfBirth || null,
      gender: String(teacher.gender || ""),
      age: Number(teacher.age || 0),
      experience: Number(teacher.experience || 0),
      bio: String(teacher.bio || ""),
      subjects: Array.isArray(teacher.subjects) ? teacher.subjects : [],
      photoPath: String(teacher.photoPath || ""),
      certificateFilePaths: Array.isArray(teacher.certificateFilePaths) ? teacher.certificateFilePaths : [],
      isVerified: Boolean(teacher.isVerified),
      isActive: Boolean(teacher.isActive),
      deactivationReason: String(teacher.deactivationReason || ""),
      deactivatedAt: teacher.deactivatedAt || null,
      deactivatedBy: String(teacher.deactivatedBy || ""),
    };
    await user.save();
    migratedCount += 1;
  }

  if (teachers.length > 0) {
    await Teacher.deleteMany({});
  }

  return { migratedCount, removedTeacherDocs: teachers.length };
}

module.exports = {
  normalizeAndDeduplicateUsersByEmail,
  synchronizeTutorRolesWithTeachers,
  reconcileUserRoleByEmail,
  migrateTeacherCollectionIntoUsers,
};
