var express = require("express");
var router = express.Router();
const { listTeachersController, removeTeacherController } = require("../controller/teacherController");
const { requireAdmin } = require("../middleware/roleAuth");

router.get("/", listTeachersController);
router.patch("/:id/remove", requireAdmin, removeTeacherController);

module.exports = router;
