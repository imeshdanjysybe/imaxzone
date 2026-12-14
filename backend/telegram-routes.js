const express = require("express");
const telegramSvc = require("./telegram-service");

function createTelegramRouter(prisma) {
  const router = express.Router();

  router.post("/telegram/webhook", async (req, res) => {
    try {
      const { callback_query } = req.body;
      
      if (callback_query) {
        const data = callback_query.data; // e.g., "approve_12"
        const callbackId = callback_query.id;
        const chatId = callback_query.message.chat.id;
        const messageId = callback_query.message.message_id;

        const parts = data.split("_");
        const action = parts[0];
        const orderId = Number(parts[1]);

        let status = "";
        if (action === "approve") status = "approved";
        if (action === "reject") status = "rejected";

        if (status) {
          // 1. Update Database
          await prisma.order.update({
            where: { id: orderId },
            data: { status: status }
          });

          // 2. Answer Telegram (to stop loading spinner)
          await telegramSvc.answerCallback(callbackId, "Order " + status + " successfully!");

          // 3. Remove buttons and update message text
          let token = process.env.TELEGRAM_BOT_TOKEN;
          let url = "https://api.telegram.org/bot" + token + "/editMessageReplyMarkup";
          await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ chat_id: chatId, message_id: messageId })
          });
        }
      }
      res.sendStatus(200);
    } catch (err) {
      console.error("Telegram webhook error:", err);
      res.sendStatus(200);
    }
  });

  return router;
}

module.exports = createTelegramRouter;
