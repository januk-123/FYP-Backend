const MessageThread = require("../model/MessageThreadModel");
const User = require("../model/userModel");

function toPhotoUrl(user) {
  const rawPath = String(user?.profilePhotoPath || user?.teacherProfile?.photoPath || "").trim();
  if (!rawPath) return "";
  const fileName = rawPath.split(/[\\/]/).pop();
  if (!fileName) return "";
  return `/uploads/${encodeURIComponent(fileName)}`;
}

async function resolveUserByEmail(email) {
  const normalizedEmail = String(email || "").toLowerCase().trim();
  if (!normalizedEmail) return null;
  return User.findOne({ email: normalizedEmail });
}

async function resolveRecipientUser(recipientUserId, recipientEmail) {
  if (recipientUserId) {
    try {
      const byId = await User.findById(recipientUserId);
      if (byId) return byId;
    } catch (_error) {
      // Ignore invalid id format and continue with fallbacks.
    }
  }

  const normalizedEmail = String(recipientEmail || "").toLowerCase().trim();
  if (!normalizedEmail) return null;

  const byEmail = await resolveUserByEmail(normalizedEmail);
  return byEmail;
}

function resolveMessageCreatedAt(message) {
  if (message?.createdAt) {
    return message.createdAt;
  }

  if (typeof message?._id?.getTimestamp === "function") {
    return message._id.getTimestamp();
  }

  return null;
}

async function sendMessageService({ senderEmail, recipientUserId, recipientEmail, text }) {
  const trimmedText = String(text || "").trim();

  if (!senderEmail || (!recipientUserId && !recipientEmail) || !trimmedText) {
    throw new Error("senderEmail, recipientUserId/recipientEmail and text are required.");
  }

  const sender = await resolveUserByEmail(senderEmail);
  const recipient = await resolveRecipientUser(recipientUserId, recipientEmail);

  if (!sender || !recipient) {
    throw new Error("Sender or recipient not found.");
  }

  if (String(sender._id) === String(recipient._id)) {
    throw new Error("You cannot message your own account.");
  }

  // Keep deterministic ordering so both directions share a single conversation thread.
  const senderId = String(sender._id);
  const recipientId = String(recipient._id);
  let studentId;
  let tutorId;

  if (senderId < recipientId) {
    studentId = sender._id;
    tutorId = recipient._id;
  } else {
    studentId = recipient._id;
    tutorId = sender._id;
  }

  const thread = await MessageThread.findOneAndUpdate(
    { student: studentId, tutor: tutorId },
    {
      $push: {
        messages: {
          sender: sender._id,
          text: trimmedText,
          createdAt: new Date(),
        },
      },
      $set: {
        lastMessageAt: new Date(),
      },
      $setOnInsert: {
        student: studentId,
        tutor: tutorId,
      },
    },
    {
      upsert: true,
      new: true,
    }
  );

  const newestMessage = thread.messages[thread.messages.length - 1];

  return {
    conversationId: String(thread._id),
    sentMessage: {
      id: String(newestMessage._id),
      text: newestMessage.text,
      createdAt: resolveMessageCreatedAt(newestMessage),
      sender: {
        id: String(sender._id),
        fullName: sender.fullName,
        email: sender.email,
        userType: sender.userType,
        photoUrl: toPhotoUrl(sender),
      },
    },
    participants: {
      senderId: String(sender._id),
      recipientId: String(recipient._id),
    },
  };
}

async function listConversationsController(req, res) {
  try {
    const requester = await resolveUserByEmail(req.query.email);
    if (!requester) {
      return res.status(400).json({ message: "Valid email is required." });
    }

    const criteria = {
      $or: [{ student: requester._id }, { tutor: requester._id }],
    };

    const threads = await MessageThread.find(criteria)
      .sort({ lastMessageAt: -1 })
      .populate("student", "fullName email userType")
      .populate("tutor", "fullName email userType")
      .lean();

    const conversations = threads.map((thread) => {
      const requesterIsStudent = String(thread.student._id) === String(requester._id);
      const otherParticipant = requesterIsStudent ? thread.tutor : thread.student;
      const lastMessage = thread.messages.length > 0 ? thread.messages[thread.messages.length - 1] : null;

      return {
        id: String(thread._id),
        participant: {
          id: String(otherParticipant._id),
          fullName: otherParticipant.fullName,
          email: otherParticipant.email,
          userType: otherParticipant.userType,
          photoUrl: toPhotoUrl(otherParticipant),
        },
        lastMessageText: lastMessage ? lastMessage.text : "",
        lastMessageAt: thread.lastMessageAt,
      };
    });

    return res.status(200).json(conversations);
  } catch (error) {
    return res.status(500).json({ message: "Unable to fetch conversations." });
  }
}

async function getConversationMessagesController(req, res) {
  try {
    const requester = await resolveUserByEmail(req.query.email);
    if (!requester) {
      return res.status(400).json({ message: "Valid email is required." });
    }

    const thread = await MessageThread.findById(req.params.id)
      .populate("student", "fullName email userType")
      .populate("tutor", "fullName email userType")
      .populate("messages.sender", "fullName email userType")
      .lean();

    if (!thread) {
      return res.status(404).json({ message: "Conversation not found." });
    }

    const isParticipant =
      String(thread.student._id) === String(requester._id) ||
      String(thread.tutor._id) === String(requester._id);

    if (!isParticipant) {
      return res.status(403).json({ message: "You are not allowed to access this conversation." });
    }

    return res.status(200).json({
      id: String(thread._id),
      participantA: {
        id: String(thread.student._id),
        fullName: thread.student.fullName,
        email: thread.student.email,
        userType: thread.student.userType,
        photoUrl: toPhotoUrl(thread.student),
      },
      participantB: {
        id: String(thread.tutor._id),
        fullName: thread.tutor.fullName,
        email: thread.tutor.email,
        userType: thread.tutor.userType,
        photoUrl: toPhotoUrl(thread.tutor),
      },
      messages: thread.messages.map((message) => ({
        id: String(message._id),
        text: message.text,
        createdAt: resolveMessageCreatedAt(message),
        sender: {
          id: String(message.sender._id),
          fullName: message.sender.fullName,
          email: message.sender.email,
          userType: message.sender.userType,
          photoUrl: toPhotoUrl(message.sender),
        },
      })),
      lastMessageAt: thread.lastMessageAt,
    });
  } catch (error) {
    return res.status(500).json({ message: "Unable to fetch messages." });
  }
}

async function sendMessageController(req, res) {
  try {
    const result = await sendMessageService(req.body);

    const io = req.app.get("io");
    if (io) {
      const payload = {
        conversationId: result.conversationId,
        message: result.sentMessage,
      };
      io.to(`user:${result.participants.senderId}`).emit("chat:new-message", payload);
      io.to(`user:${result.participants.recipientId}`).emit("chat:new-message", payload);
    }

    return res.status(201).json({
      message: "Message sent successfully.",
      conversationId: result.conversationId,
      sentMessage: result.sentMessage,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to send message.";
    if (
      message.includes("required") ||
      message.includes("not found") ||
      message.includes("allowed")
    ) {
      return res.status(400).json({ message });
    }
    return res.status(500).json({ message: "Unable to send message." });
  }
}

module.exports = {
  listConversationsController,
  getConversationMessagesController,
  sendMessageController,
  sendMessageService,
  resolveUserByEmail,
};
