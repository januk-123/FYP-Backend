var express = require("express");
var router = express.Router();
var multer = require("multer");
var path = require("path");
const {
  submitVerificationController,
  getSelfTutorProfileController,
  updateSelfTutorProfileController,
  listVerificationsController,
  reviewVerificationController,
} = require("../controller/tutorController");
const { requireAdmin } = require("../middleware/roleAuth");

// Store uploaded files in the uploads/ directory
var storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, path.join(__dirname, "../uploads"));
  },
  filename: function (req, file, cb) {
    var uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, uniqueSuffix + "-" + file.originalname);
  },
});

var upload = multer({ storage: storage });

var uploadFields = upload.fields([
  { name: "profilePhoto", maxCount: 1 },
  { name: "citizenshipFile", maxCount: 1 },
  { name: "certificateFiles", maxCount: 10 },
]);

var tutorSelfUpdateFields = upload.fields([
  { name: "profilePhoto", maxCount: 1 },
  { name: "certificateFiles", maxCount: 10 },
]);

router.post("/verification", uploadFields, submitVerificationController);
router.get("/me", getSelfTutorProfileController);
router.patch("/me", tutorSelfUpdateFields, updateSelfTutorProfileController);
router.get("/profile", getSelfTutorProfileController);
router.patch("/profile", tutorSelfUpdateFields, updateSelfTutorProfileController);
router.get("/verifications", requireAdmin, listVerificationsController);
router.patch("/verification/:id/review", requireAdmin, reviewVerificationController);

module.exports = router;
