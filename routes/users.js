var express = require('express');
var router = express.Router();
const User = require('../model/userModel');
const AdminActionLog = require('../model/AdminActionLogModel');
const { requireAdmin, requirePrimaryAdmin } = require('../middleware/roleAuth');

function hasMeaningfulTeacherProfile(user) {
  const profile = user?.teacherProfile || {};
  if (profile.isActive || profile.isVerified) return true;

  const hasDocs =
    Boolean(String(profile.photoPath || '').trim()) ||
    (Array.isArray(profile.certificateFilePaths) && profile.certificateFilePaths.length > 0);
  const hasTutorFields =
    Boolean(String(profile.education || '').trim()) ||
    Boolean(String(profile.bio || '').trim()) ||
    (Array.isArray(profile.subjects) && profile.subjects.length > 0) ||
    Number(profile.experience || 0) > 0;

  return hasDocs || hasTutorFields;
}

function resolveBaseRole(user) {
  const stored = String(user?.baseUserType || '').trim().toLowerCase();
  if (stored === 'student' || stored === 'tutor') return stored;
  return hasMeaningfulTeacherProfile(user) ? 'tutor' : 'student';
}

router.get('/', requireAdmin, async function(req, res) {
  try {
    const users = await User.find({}).sort({ createdAt: -1 }).lean();

    return res.status(200).json(
      users.map((user) => ({
        id: String(user._id),
        fullName: user.fullName,
        email: user.email,
        userType: user.userType,
        baseUserType: user.baseUserType || null,
        isTutorVerified: Boolean(user.isTutorVerified),
        createdAt: user.createdAt,
      }))
    );
  } catch (_error) {
    return res.status(500).json({ message: 'Unable to fetch users.' });
  }
});

router.patch('/:id/role', requireAdmin, async function(req, res) {
  try {
    const allowedRoles = ['student', 'tutor', 'admin', 'subadmin'];
    const userType = String(req.body.userType || '').trim().toLowerCase();

    if (!allowedRoles.includes(userType)) {
      return res.status(400).json({ message: 'Invalid role. Use student, tutor, admin, or subadmin.' });
    }

    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    if (userType === 'admin' || user.userType === 'admin') {
      if (req.admin?.userType !== 'admin') {
        return res.status(403).json({ message: 'Only admin can assign or remove admin role.' });
      }
    }

    if (userType === 'subadmin' || user.userType === 'subadmin') {
      if (req.admin?.userType !== 'admin') {
        return res.status(403).json({ message: 'Only admin can assign or remove sub-admin role.' });
      }
    }

    if (user.userType === 'admin' && userType !== 'admin') {
      const adminCount = await User.countDocuments({ userType: 'admin' });
      if (adminCount <= 1) {
        return res.status(400).json({ message: 'At least one admin account must remain.' });
      }
    }

    if (userType === 'subadmin') {
      if (!['student', 'tutor'].includes(user.userType)) {
        return res.status(400).json({ message: 'Only student or tutor accounts can become sub-admin.' });
      }
      user.baseUserType = user.userType;
    }

    if (user.userType === 'subadmin' && userType !== 'subadmin') {
      user.baseUserType = null;
    }

    user.userType = userType;
    await user.save();

    return res.status(200).json({
      message: 'User role updated successfully.',
      user: {
        id: String(user._id),
        fullName: user.fullName,
        email: user.email,
        userType: user.userType,
      },
    });
  } catch (_error) {
    return res.status(500).json({ message: 'Unable to update user role.' });
  }
});

router.get('/sub-admins', requirePrimaryAdmin, async function(req, res) {
  try {
    const subAdmins = await User.find({ userType: 'subadmin' }).sort({ createdAt: -1 }).lean();
    return res.status(200).json(
      subAdmins.map((user) => ({
        id: String(user._id),
        fullName: user.fullName,
        email: user.email,
        userType: user.userType,
        baseUserType: resolveBaseRole(user),
        createdAt: user.createdAt,
      }))
    );
  } catch (_error) {
    return res.status(500).json({ message: 'Unable to fetch sub-admins.' });
  }
});

router.get('/sub-admin-audit', requirePrimaryAdmin, async function(req, res) {
  try {
    const logs = await AdminActionLog.find({
      actionType: { $in: ['subadmin_added', 'subadmin_removed'] },
    })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    return res.status(200).json(
      logs.map((log) => ({
        id: String(log._id),
        actionType: log.actionType,
        actor: log.actor,
        target: log.target,
        createdAt: log.createdAt,
      }))
    );
  } catch (_error) {
    return res.status(500).json({ message: 'Unable to fetch sub-admin audit logs.' });
  }
});

router.post('/:id/sub-admin', requirePrimaryAdmin, async function(req, res) {
  try {
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    if (user.userType === 'admin') {
      return res.status(400).json({ message: 'Admin user cannot be converted to sub-admin.' });
    }

    if (!['student', 'tutor', 'subadmin'].includes(user.userType)) {
      return res.status(400).json({ message: 'Only student or tutor accounts can become sub-admin.' });
    }

    if (user.userType !== 'subadmin') {
      const previousRole = user.userType;
      user.baseUserType = user.userType;
      user.userType = 'subadmin';
      await user.save();

      await AdminActionLog.create({
        actionType: 'subadmin_added',
        actor: {
          userId: req.admin.id,
          email: req.admin.email,
          fullName: req.admin.fullName,
          userType: req.admin.userType,
        },
        target: {
          userId: user._id,
          email: user.email,
          fullName: user.fullName,
          previousRole,
          nextRole: 'subadmin',
        },
      });
    }

    if (user.userType === 'subadmin' && !user.baseUserType) {
      user.baseUserType = resolveBaseRole(user);
      await user.save();
    }

    return res.status(200).json({
      message: 'Sub-admin added successfully.',
      user: {
        id: String(user._id),
        fullName: user.fullName,
        email: user.email,
        userType: user.userType,
        baseUserType: user.baseUserType,
      },
    });
  } catch (_error) {
    return res.status(500).json({ message: 'Unable to add sub-admin.' });
  }
});

router.delete('/:id/sub-admin', requirePrimaryAdmin, async function(req, res) {
  try {
    const user = await User.findById(req.params.id);
    if (!user) {
      return res.status(404).json({ message: 'User not found.' });
    }

    if (user.userType !== 'subadmin') {
      return res.status(400).json({ message: 'User is not a sub-admin.' });
    }

    const previousRole = user.userType;
    const nextRole = resolveBaseRole(user);

    user.userType = nextRole;
    user.baseUserType = null;
    await user.save();

    await AdminActionLog.create({
      actionType: 'subadmin_removed',
      actor: {
        userId: req.admin.id,
        email: req.admin.email,
        fullName: req.admin.fullName,
        userType: req.admin.userType,
      },
      target: {
        userId: user._id,
        email: user.email,
        fullName: user.fullName,
        previousRole,
        nextRole,
      },
    });

    return res.status(200).json({
      message: 'Sub-admin removed successfully.',
      user: {
        id: String(user._id),
        fullName: user.fullName,
        email: user.email,
        userType: user.userType,
      },
    });
  } catch (_error) {
    return res.status(500).json({ message: 'Unable to remove sub-admin.' });
  }
});

module.exports = router;
