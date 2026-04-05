var express = require("express");
var router = express.Router();
const {
  listConversationsController,
  getConversationMessagesController,
  sendMessageController,
} = require("../controller/messageController");

router.get("/conversations", listConversationsController);
router.get("/conversations/:id", getConversationMessagesController);
router.post("/send", sendMessageController);

module.exports = router;
