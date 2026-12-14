async function sendTelegramMessage(text, inlineKeyboard = null) {
  let token = process.env.TELEGRAM_BOT_TOKEN;
  let chatId = process.env.TELEGRAM_CHAT_ID;
  
  if (!token) return;
  if (!chatId) return;

  let url = "https://api.telegram.org/bot" + token + "/sendMessage";
  
  let body = {
    chat_id: chatId,
    text: text,
    parse_mode: "HTML"
  };

  if (inlineKeyboard) {
    body.reply_markup = { inline_keyboard: inlineKeyboard };
  }

  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
  } catch (err) {
    console.error("Telegram alert failed:", err.message);
  }
}

async function answerCallback(callbackQueryId, text) {
  let token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return;
  let url = "https://api.telegram.org/bot" + token + "/answerCallbackQuery";
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callback_query_id: callbackQueryId, text: text })
    });
  } catch (err) {}
}

module.exports = { sendTelegramMessage, answerCallback };
