const express = require("express");
const jwt = require("jsonwebtoken");

function createOrderRouter(prisma) {
  const router = express.Router();
  let JWT_SECRET = process.env.JWT_SECRET;
  if (!JWT_SECRET) JWT_SECRET = "change-me-in-env";

  let FRONTEND_URL = process.env.FRONTEND_URL;
  if (!FRONTEND_URL) FRONTEND_URL = "https://imaxzone.my.id";

  async function optionalAuth(req, res, next) {
    try {
      const auth = req.headers.authorization;
      let token = null;
      if (auth && auth.startsWith("Bearer ")) token = auth.slice(7);
      if (!token) return res.status(401).json({ success: false, message: "Login required" });

      let payload;
      try { payload = jwt.verify(token, JWT_SECRET); }
      catch (e) { return res.status(401).json({ success: false, message: "Invalid or expired token" }); }

      const targetId = payload.id || payload.adminId;

      if (payload.type === "admin" || payload.adminId) {
        const admin = await prisma.admin.findUnique({ where: { id: targetId } });
        if (admin) {
          req.admin = { id: admin.id, email: admin.email };
          req.isAdmin = true;
          return next();
        }
      }

      const user = await prisma.user.findUnique({ where: { id: targetId } });
      if (user) {
        req.user = user;
        if (user.role === "admin" || user.role === "manager") req.isAdmin = true;
        else req.isAdmin = false;
        return next();
      }

      return res.status(401).json({ success: false, message: "User not found" });
    } catch (err) {
      return res.status(401).json({ success: false, message: "Invalid or expired token" });
    }
  }

  function requireAdmin(req, res, next) {
    if (!req.isAdmin) return res.status(403).json({ success: false, message: "Admin authentication required" });
    next();
  }

  function makeOrderNumber() {
    const d = new Date();
    const ymd = String(d.getFullYear()).slice(2) + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0");
    const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
    return "IZ" + ymd + "-" + rand;
  }

  router.post("/orders", optionalAuth, async (req, res) => {
    try {
      if (!req.user) return res.status(403).json({ success: false, message: "Only users can place orders" });
      let b = req.body;
      const pkg = await prisma.vPSPackage.findUnique({ where: { id: Number(b.packageId) } });
      if (!pkg) return res.status(404).json({ success: false, message: "Package not found" });

      const order = await prisma.order.create({
        data: {
          orderNumber: makeOrderNumber(),
          userId: req.user.id,
          packageId: pkg.id,
          packageName: pkg.name,
          provider: pkg.provider,
          cpuCores: pkg.cpuCores,
          ramGb: pkg.ramGb,
          storageGb: pkg.storageGb,
          priceUsd: pkg.priceUsd,
          currency: "USD",
          status: "pending",
          notes: b.notes ? String(b.notes).slice(0, 500) : null
        },
        include: { user: true }
      });

      try {
        const emailSvc = require("./email-service");
        await emailSvc.sendOrderConfirmation(order, order.user);
        await emailSvc.sendAdminNewOrder(order, order.user);
      } catch (e) { console.warn("Order emails failed:", e.message); }

      try {
        const telegramSvc = require("./telegram-service");
        const adminMsg = "<b>NEW ORDER RECEIVED</b> || " +
          "<b>Order:</b> #" + order.orderNumber + " || " +
          "<b>Package:</b> " + order.packageName + " || " +
          "<b>Provider:</b> " + order.provider + " || " +
          "<b>Price:</b> $" + order.priceUsd + "/mo || " +
          "<b>Customer:</b> " + (order.user.name || order.user.email);
        
        const inlineKeyboard = [
          [
            { text: "Approve", callback_data: "approve_" + order.id },
            { text: "Reject", callback_data: "reject_" + order.id }
          ]
        ];
        
        await telegramSvc.sendTelegramMessage(adminMsg, inlineKeyboard);
      } catch (e) { console.warn("Telegram alert failed:", e.message); }

      res.json({ success: true, data: order });
    } catch (err) {
      console.error(err);
      res.status(500).json({ success: false, message: "Order failed" });
    }
  });

  router.get("/orders/my", optionalAuth, async (req, res) => {
    try {
      if (!req.user) return res.status(403).json({ success: false, message: "User only" });
      const orders = await prisma.order.findMany({
        where: { userId: req.user.id },
        orderBy: { createdAt: "desc" },
        include: { payments: true }
      });
      res.json({ success: true, data: orders });
    } catch (err) { res.status(500).json({ success: false, message: "Error" }); }
  });

  router.get("/admin/orders", optionalAuth, requireAdmin, async (req, res) => {
    try {
      const orders = await prisma.order.findMany({
        orderBy: { createdAt: "desc" },
        include: { user: { select: { id: true, name: true, email: true } }, payments: true }
      });
      res.json({ success: true, data: orders });
    } catch (err) { res.status(500).json({ success: false, message: "Error" }); }
  });

  router.patch("/admin/orders/:id", optionalAuth, requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const allowed = ["pending", "approved", "rejected", "paid", "provisioned", "cancelled"];
      const data = {};
      
      if (req.body.status && allowed.indexOf(req.body.status) !== -1) data.status = req.body.status;
      
      if (req.body.serverIp !== undefined) data.serverIp = req.body.serverIp;
      if (req.body.serverUser !== undefined) data.serverUser = req.body.serverUser;
      if (req.body.serverPass !== undefined) data.serverPass = req.body.serverPass;

      const updated = await prisma.order.update({ where: { id: id }, data: data, include: { user: true } });

      try {
        const emailSvc = require("./email-service");
        if (data.status === "approved") {
          const payLink = FRONTEND_URL + "/#dashboard";
          await emailSvc.sendPaymentLink(updated, updated.user, payLink);
        }
        if (data.status === "provisioned") {
          await emailSvc.sendVpsDetails(updated, updated.user); 
        }
      } catch (e) { console.warn("Admin order email failed:", e.message); }

      res.json({ success: true, data: updated });
    } catch (err) { res.status(500).json({ success: false, message: "Update failed" }); }
  });

  return router;
}

module.exports = createOrderRouter;
