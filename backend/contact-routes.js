const express = require("express");
const emailSvc = require("./email-service");

function createContactRouter(prisma) {
  const router = express.Router();

  router.post("/contact", async (req, res) => {
    try {
      const { name, email, message } = req.body;
      if (!name || !email || !message) {
        return res.status(400).json({ success: false, message: "All fields are required" });
      }
      await emailSvc.sendContactMessage(name, email, message);
      res.json({ success: true, message: "Message sent successfully" });
    } catch (err) {
      console.error("Contact form error:", err);
      res.status(500).json({ success: false, message: "Failed to send message" });
    }
  });

  return router;
}

module.exports = createContactRouter;
