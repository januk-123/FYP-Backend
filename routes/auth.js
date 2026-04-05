var express = require("express");
var router = express.Router();
var multer = require("multer");
var path = require("path");
const {
  signupController,
  verifySignupCodeController,
  loginController,
  bootstrapAdminController,
  getProfileController,
  updateProfileController,
  updateProfilePhotoController,
  deleteAccountController,
} = require("../controller/authController");

var photoStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, path.join(__dirname, "../uploads"));
  },
  filename: function (req, file, cb) {
    var uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    var extension = path.extname(file.originalname || "").toLowerCase();
    cb(null, uniqueSuffix + extension);
  },
});

var uploadPhoto = multer({
  storage: photoStorage,
  fileFilter: function (req, file, cb) {
    if (!file.mimetype.startsWith("image/")) {
      return cb(new Error("Only image files are allowed."));
    }
    cb(null, true);
  },
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
});

router.post("/signup", signupController);
router.get("/signup/verify", verifySignupCodeController);
router.post("/signup/verify", verifySignupCodeController);
router.post("/login", loginController);
router.post("/admin/bootstrap", bootstrapAdminController);
router.get("/profile", getProfileController);
router.patch("/profile", updateProfileController);
router.put("/profile", updateProfileController);
router.post("/profile/update", updateProfileController);
router.patch("/profile/photo", uploadPhoto.single("photo"), updateProfilePhotoController);
router.delete("/profile", deleteAccountController);

module.exports = router;
