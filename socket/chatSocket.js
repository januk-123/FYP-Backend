const { Server } = require("socket.io");
const {
  sendMessageService,
  resolveUserByEmail,
} = require("../controller/messageController");

function initializeSocket(server, app) {
  const frontendUrl = String(process.env.FRONTEND_URL || "").trim();
  const io = new Server(server, {
    cors: {
      origin: frontendUrl || "*",
      methods: ["GET", "POST", "PATCH"],
      credentials: false,
    },
    path: "/socket.io",
  });

  app.set("io", io);

  io.engine.on("connection_error", (error) => {
    console.error("[socket] connection error", {
      code: error.code,
      message: error.message,
      context: error.context,
    });
  });

  io.on("connection", async (socket) => {
    try {
      const initialEmail = String(socket.handshake.query?.email || "").toLowerCase().trim();
      if (initialEmail) {
        const user = await resolveUserByEmail(initialEmail);
        if (user) {
          socket.data.userId = String(user._id);
          socket.data.email = user.email;
          socket.join(`user:${socket.data.userId}`);
        }
      }
    } catch (_error) {
      // Ignore handshake enrichment failures and allow retry via register event.
    }

    socket.on("chat:register", async (payload, ack) => {
      try {
        const email = String(payload?.email || "").toLowerCase().trim();
        const user = await resolveUserByEmail(email);
        if (!user) {
          if (typeof ack === "function") ack({ ok: false, message: "User not found." });
          return;
        }

        socket.data.userId = String(user._id);
        socket.data.email = user.email;
        socket.join(`user:${socket.data.userId}`);

        if (typeof ack === "function") ack({ ok: true });
      } catch (error) {
        if (typeof ack === "function") {
          ack({ ok: false, message: error instanceof Error ? error.message : "Unable to register socket." });
        }
      }
    });

    socket.on("chat:send", async (payload, ack) => {
      try {
        const senderEmail =
          String(socket.data.email || "").toLowerCase().trim() ||
          String(payload?.senderEmail || "").toLowerCase().trim();

        const result = await sendMessageService({
          senderEmail,
          recipientUserId: payload?.recipientUserId,
          recipientEmail: payload?.recipientEmail,
          text: payload?.text,
        });

        const eventPayload = {
          conversationId: result.conversationId,
          message: result.sentMessage,
        };

        io.to(`user:${result.participants.senderId}`).emit("chat:new-message", eventPayload);
        io.to(`user:${result.participants.recipientId}`).emit("chat:new-message", eventPayload);

        if (typeof ack === "function") {
          ack({ ok: true, ...eventPayload });
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unable to send message.";
        if (typeof ack === "function") {
          ack({ ok: false, message });
        } else {
          socket.emit("chat:error", { message });
        }
      }
    });
  });

  return io;
}

module.exports = {
  initializeSocket,
};
