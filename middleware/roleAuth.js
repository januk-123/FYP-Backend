const User = require("../model/userModel");

function getRequesterEmail(req) {
  const headerEmail = req.headers["x-user-email"];
  if (typeof headerEmail === "string" && headerEmail.trim()) {
    return headerEmail.toLowerCase().trim();
  }

  const bodyEmail = req.body?.adminEmail;
  if (typeof bodyEmail === "string" && bodyEmail.trim()) {
    return bodyEmail.toLowerCase().trim();
  }

  const queryEmail = req.query?.adminEmail;
  if (typeof queryEmail === "string" && queryEmail.trim()) {
    return queryEmail.toLowerCase().trim();
  }

  return "";
}

async function requireAdmin(req, res, next) {
  try {
    const requesterEmail = getRequesterEmail(req);
    if (!requesterEmail) {
      return res.status(401).json({ message: "Admin identity is required." });
    }

    const actor = await User.findOne({ email: requesterEmail }).lean();
    if (!actor || !["admin", "subadmin"].includes(actor.userType)) {
      return res.status(403).json({ message: "Admin or sub-admin access required." });
    }

    req.admin = {
      id: String(actor._id),
      email: actor.email,
      fullName: actor.fullName,
      userType: actor.userType,
    };

    return next();
  } catch (error) {
    return res.status(500).json({ message: "Unable to verify admin access." });
  }
}

async function requirePrimaryAdmin(req, res, next) {
  try {
    const requesterEmail = getRequesterEmail(req);
    if (!requesterEmail) {
      return res.status(401).json({ message: "Admin identity is required." });
    }

    const actor = await User.findOne({ email: requesterEmail }).lean();
    if (!actor || actor.userType !== "admin") {
      return res.status(403).json({ message: "Primary admin access required." });
    }

    req.admin = {
      id: String(actor._id),
      email: actor.email,
      fullName: actor.fullName,
      userType: actor.userType,
    };

    return next();
  } catch (error) {
    return res.status(500).json({ message: "Unable to verify admin access." });
  }
}

module.exports = {
  requireAdmin,
  requirePrimaryAdmin,
};
