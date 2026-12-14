const express = require("express");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");

function createPaymentRouter(prisma) {
  const router = express.Router();

  let MERCHANT_ID = process.env.PAYHERE_MERCHANT_ID;
  if (!MERCHANT_ID) MERCHANT_ID = "";
  MERCHANT_ID = MERCHANT_ID.trim();

  let MERCHANT_SECRET = process.env.PAYHERE_MERCHANT_SECRET;
  if (!MERCHANT_SECRET) MERCHANT_SECRET = "";
  MERCHANT_SECRET = MERCHANT_SECRET.trim(); // 👈 මේක තමයි Unauthorized Error එක හැදුවේ

  let MODE = process.env.PAYHERE_MODE;
  if (!MODE) MODE = "sandbox";

  let JWT_SECRET = process.env.JWT_SECRET;
  if (!JWT_SECRET) JWT_SECRET = "change-me-in-env";

  let CHECKOUT_URL = "https://sandbox.payhere.lk/pay/checkout";
  if (MODE === "live") CHECKOUT_URL = "https://www.payhere.lk/pay/checkout";

  let FRONTEND_URL = process.env.FRONTEND_URL;
  if (!FRONTEND_URL) FRONTEND_URL = "https://imaxzone.my.id";

  // ============================================================
  // POST /api/payments/initiate
  // ============================================================
  router.post("/payments/initiate", async (req, res) => {
    try {
      const auth = req.headers.authorization;
      let token = null;
      if (auth && auth.startsWith("Bearer ")) token = auth.slice(7);
      if (!token) return res.status(401).json({ success: false, message: "Login required" });

      let payload;
      try { 
        payload = jwt.verify(token, JWT_SECRET); 
      } catch (e) { 
        return res.status(401).json({ success: false, message: "Invalid token" }); 
      }

      const orderId = Number(req.body.orderId);
      if (!Number.isInteger(orderId)) return res.status(400).json({ success: false, message: "Invalid order" });

      const order = await prisma.order.findUnique({ 
        where: { id: orderId }, 
        include: { user: true } 
      });
      
      if (!order) return res.status(404).json({ success: false, message: "Order not found" });
      if (order.userId !== payload.id) return res.status(403).json({ success: false, message: "Not your order" });
      if (order.status !== "approved") return res.status(400).json({ success: false, message: "Order is not ready for payment" });

      const amount = Number(order.priceUsd).toFixed(2);
      let currency = order.currency;
      if (!currency) currency = "USD";

      // PayHere Hash Generation
      const secretHash = crypto.createHash("md5").update(MERCHANT_SECRET).digest("hex").toUpperCase();
      const hashString = MERCHANT_ID + order.orderNumber + amount + currency + secretHash;
      const hash = crypto.createHash("md5").update(hashString).digest("hex").toUpperCase();

      let userName = order.user.name;
      if (!userName) userName = "Customer";
      const nameParts = userName.split(" ");
      
      let firstName = nameParts[0];
      if (!firstName) firstName = "Customer";
      
      let lastName = nameParts.slice(1).join(" ");
      if (!lastName) lastName = "User";

      const notifyUrl = FRONTEND_URL + "/api/payments/notify";
      const returnUrl = FRONTEND_URL + "/#dashboard";
      const cancelUrl = FRONTEND_URL + "/#dashboard";

      const paymentPayload = {
        sandbox: MODE !== "live",
        merchant_id: MERCHANT_ID,
        return_url: returnUrl,
        cancel_url: cancelUrl,
        notify_url: notifyUrl,
        order_id: order.orderNumber,
        items: order.packageName + " VPS - " + order.provider,
        amount: amount,
        currency: currency,
        hash: hash,
        first_name: firstName,
        last_name: lastName,
        email: order.user.email,
        phone: "0770000000",
        address: "N/A",
        city: "Colombo",
        country: "Sri Lanka"
      };

      await prisma.payment.upsert({
        where: { gatewayOrderId: order.orderNumber },
        update: { amount: Number(amount), currency: currency, status: "pending" },
        create: {
          orderId: order.id,
          gateway: "payhere",
          gatewayOrderId: order.orderNumber,
          amount: Number(amount),
          currency: currency,
          status: "pending"
        }
      });

      res.json({ success: true, checkoutUrl: CHECKOUT_URL, payload: paymentPayload });
    } catch (err) {
      console.error("Initiate payment error:", err);
      res.status(500).json({ success: false, message: "Payment initiation failed" });
    }
  });

  // ============================================================
  // POST /api/payments/notify (Webhook)
  // ============================================================
  router.post("/payments/notify", express.urlencoded({ extended: true }), async (req, res) => {
    try {
      const b = req.body;
      if (!b) return res.status(400).send("No body");

      const merchantId = b.merchant_id;
      const orderId = b.order_id;
      const payhereAmount = b.payhere_amount;
      const payhereCurrency = b.payhere_currency;
      const statusCode = b.status_code;
      const md5sig = b.md5sig;
      const paymentId = b.payment_id;

      const secretHash = crypto.createHash("md5").update(MERCHANT_SECRET).digest("hex").toUpperCase();
      const localHashString = merchantId + orderId + payhereAmount + payhereCurrency + statusCode + secretHash;
      const localSig = crypto.createHash("md5").update(localHashString).digest("hex").toUpperCase();

      if (localSig !== md5sig) {
        console.warn("PayHere notify: hash mismatch for order", orderId);
        return res.status(400).send("Invalid signature");
      }

      const payment = await prisma.payment.findUnique({ where: { gatewayOrderId: orderId } });
      if (!payment) {
        console.warn("PayHere notify: payment not found", orderId);
        return res.status(404).send("Payment not found");
      }

      let newStatus = "pending";
      if (statusCode === "2") newStatus = "success";
      else if (statusCode === "0") newStatus = "pending";
      else if (statusCode === "-1") newStatus = "failed";
      else if (statusCode === "-2") newStatus = "failed";
      else if (statusCode === "-3") newStatus = "failed";

      let methodVal = null;
      if (b.method) methodVal = b.method;

      let paymentIdVal = null;
      if (paymentId) paymentIdVal = paymentId;

      let md5sigVal = null;
      if (md5sig) md5sigVal = md5sig;

      await prisma.payment.update({
        where: { id: payment.id },
        data: {
          status: newStatus,
          payherePaymentId: paymentIdVal,
          md5sig: md5sigVal,
          method: methodVal,
          rawResponse: JSON.stringify(b)
        }
      });

      if (newStatus === "success") {
        const order = await prisma.order.findUnique({
          where: { id: payment.orderId },
          include: { user: true }
        });
        if (order) {
          await prisma.order.update({ where: { id: order.id }, data: { status: "paid" } });
          try {
            const emailSvc = require("./email-service");
            await emailSvc.sendPaymentReceived(order, order.user);
          } catch (e) {
            console.warn("Email failed:", e.message);
          }
        }
      }

      res.status(200).send("OK");
    } catch (err) {
      console.error("PayHere notify error:", err);
      res.status(500).send("Error");
    }
  });

  // ============================================================
  // GET /api/payments/status/:orderNumber
  // ============================================================
  router.get("/payments/status/:orderNumber", async (req, res) => {
    try {
      const payment = await prisma.payment.findUnique({ where: { gatewayOrderId: req.params.orderNumber } });
      if (!payment) return res.status(404).json({ success: false, message: "Not found" });
      res.json({ success: true, data: payment });
    } catch (err) {
      res.status(500).json({ success: false, message: "Error" });
    }
  });

  return router;
}

module.exports = createPaymentRouter;
