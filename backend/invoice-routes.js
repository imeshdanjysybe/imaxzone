const express = require("express");
const jwt = require("jsonwebtoken");
const PDFDocument = require("pdfkit");

function createInvoiceRouter(prisma) {
  const router = express.Router();
  let JWT_SECRET = process.env.JWT_SECRET;
  if (!JWT_SECRET) JWT_SECRET = "change-me-in-env";

  router.get("/orders/:id/invoice", async (req, res) => {
    try {
      const auth = req.headers.authorization;
      let token = null;
      if (auth && auth.startsWith("Bearer ")) token = auth.slice(7);
      if (!token) return res.status(401).send("Login required");

      let payload;
      try { payload = jwt.verify(token, JWT_SECRET); }
      catch (e) { return res.status(401).send("Invalid token"); }

      const orderId = Number(req.params.id);
      const order = await prisma.order.findUnique({
        where: { id: orderId },
        include: { user: true }
      });

      if (!order) return res.status(404).send("Order not found");
      
      if (order.userId !== payload.id) {
        return res.status(403).send("Unauthorized");
      }

      const doc = new PDFDocument({ margin: 50 });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", "attachment; filename=invoice-" + order.orderNumber + ".pdf");
      
      doc.pipe(res);

      doc.fontSize(24).fillColor("#2563FF").text("IMAXZONE", { align: "left" });
      doc.fontSize(10).fillColor("#666666").text("Digital Projects & Technology", { align: "left" });
      doc.moveDown(2);

      doc.fontSize(20).fillColor("#000000").text("INVOICE", { align: "right" });
      doc.fontSize(10).text("Invoice #: " + order.orderNumber, { align: "right" });
      doc.text("Date: " + new Date(order.createdAt).toLocaleDateString(), { align: "right" });
      doc.moveDown(2);

      doc.fontSize(12).fillColor("#000000").text("Billed To:", { continued: false });
      doc.fontSize(10).fillColor("#444444").text(order.user.name);
      doc.text(order.user.email);
      doc.moveDown(2);

      const tableTop = 250;
      doc.fontSize(10).fillColor("#000000").text("Description", 50, tableTop);
      doc.text("Provider", 300, tableTop);
      doc.text("Price", 450, tableTop, { width: 90, align: "right" });
      doc.moveTo(50, tableTop + 15).lineTo(550, tableTop + 15).stroke("#cccccc");

      const itemY = tableTop + 25;
      doc.fontSize(10).fillColor("#444444").text(order.packageName + " VPS", 50, itemY);
      doc.text(order.provider, 300, itemY);
      doc.text("$" + Number(order.priceUsd).toFixed(2), 450, itemY, { width: 90, align: "right" });
      doc.moveTo(50, itemY + 20).lineTo(550, itemY + 20).stroke("#cccccc");

      const totalY = itemY + 40;
      doc.fontSize(12).fillColor("#000000").text("Total:", 350, totalY);
      doc.fontSize(14).fillColor("#2563FF").text("$" + Number(order.priceUsd).toFixed(2) + " " + order.currency, 450, totalY, { width: 90, align: "right" });

      doc.moveDown(4);
      doc.fontSize(10).fillColor("#999999").text("Thank you for choosing IMAXZONE!", { align: "center" });

      doc.end();

    } catch (err) {
      console.error("Invoice error:", err);
      res.status(500).send("Error generating invoice");
    }
  });

  return router;
}

module.exports = createInvoiceRouter;
