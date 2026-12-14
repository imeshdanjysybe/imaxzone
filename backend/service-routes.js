const express = require("express");

function createServiceRouter(prisma, authenticateAdmin) {
  const router = express.Router();

  // ============================================================
  // GET /api/services — PUBLIC (active only)
  // ============================================================
  router.get("/services", async (req, res) => {
    try {
      const services = await prisma.service.findMany({
        where: { isActive: true },
        orderBy: { createdAt: "asc" }
      });
      res.json({ success: true, data: services });
    } catch (err) {
      console.error("List services error:", err);
      res.status(500).json({
        success: false,
        message: "Error fetching services"
      });
    }
  });

  // ============================================================
  // GET /api/admin/services — ADMIN (all)
  // ============================================================
  router.get("/admin/services", authenticateAdmin, async (req, res) => {
    try {
      const services = await prisma.service.findMany({
        orderBy: { createdAt: "asc" }
      });
      res.json({ success: true, data: services });
    } catch (err) {
      console.error("List admin services error:", err);
      res.status(500).json({
        success: false,
        message: "Error fetching services"
      });
    }
  });

  // ============================================================
  // POST /api/admin/services — ADMIN (create)
  // ============================================================
  router.post("/admin/services", authenticateAdmin, async (req, res) => {
    try {
      const { title, description, icon, status, tagline, long, features } = req.body;

      if (!title || !description) {
        return res.status(400).json({
          success: false,
          message: "Title and description required"
        });
      }

      const service = await prisma.service.create({
        data: {
          title: String(title).trim(),
          description: String(description).trim(),
          icon: icon || "rocket",
          status: ["live", "coming"].includes(status) ? status : "live",
          tagline: tagline ? String(tagline).trim() : null,
          long: long ? String(long).trim() : null,
          features: Array.isArray(features) ? features : [],
          isActive: true
        }
      });

      res.json({
        success: true,
        message: "Service created",
        data: service
      });
    } catch (err) {
      console.error("Create service error:", err);
      res.status(500).json({
        success: false,
        message: "Error creating service"
      });
    }
  });

  // ============================================================
  // PATCH /api/admin/services/:id — ADMIN (update)
  // ============================================================
  router.patch("/admin/services/:id", authenticateAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        return res.status(400).json({ success: false, message: "Invalid ID" });
      }

      const data = { ...req.body };
      if (data.features !== undefined && !Array.isArray(data.features)) {
        data.features = [];
      }

      const service = await prisma.service.update({ where: { id }, data });
      res.json({ success: true, message: "Service updated", data: service });
    } catch (err) {
      if (err.code === "P2025") {
        return res.status(404).json({ success: false, message: "Service not found" });
      }
      console.error("Update service error:", err);
      res.status(500).json({
        success: false,
        message: "Error updating service"
      });
    }
  });

  // ============================================================
  // DELETE /api/admin/services/:id — ADMIN (delete)
  // ============================================================
  router.delete("/admin/services/:id", authenticateAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        return res.status(400).json({ success: false, message: "Invalid ID" });
      }

      await prisma.service.delete({ where: { id } });
      res.json({ success: true, message: "Service deleted" });
    } catch (err) {
      if (err.code === "P2025") {
        return res.status(404).json({ success: false, message: "Service not found" });
      }
      console.error("Delete service error:", err);
      res.status(500).json({
        success: false,
        message: "Error deleting service"
      });
    }
  });

  return router;
}

module.exports = createServiceRouter;
