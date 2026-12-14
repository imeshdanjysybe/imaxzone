const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

function createAdminRouter(prisma) {
  const router = express.Router();
  
  let JWT_SECRET = process.env.JWT_SECRET;
  if (!JWT_SECRET) JWT_SECRET = "change-me-in-env";

  // ============================================================
  // POST /api/admin/login
  // ============================================================
  router.post("/admin/login", async (req, res) => {
    try {
      const { email, password } = req.body;
      if (!email || !password) {
        return res.status(400).json({ success: false, message: "Email and password required" });
      }

      const normalizedEmail = email.trim().toLowerCase();
      let passwordHash = null;
      let account = null;

      // Try Admin table
      const admin = await prisma.admin.findUnique({ where: { email: normalizedEmail } });
      if (admin) {
        passwordHash = admin.passwordHash;
        account = admin;
      } else {
        // Try User table with admin role
        const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
        if (user && (user.role === "admin" || user.role === "manager")) {
          passwordHash = user.passwordHash;
          account = user;
        }
      }

      if (!passwordHash) {
        return res.status(401).json({ success: false, message: "Invalid email or password" });
      }

      const ok = await bcrypt.compare(password, passwordHash);
      if (!ok) {
        return res.status(401).json({ success: false, message: "Invalid email or password" });
      }

      // ✅ Token sign with correct payload format
      const token = jwt.sign(
        { id: account.id, email: account.email, type: "admin" },
        JWT_SECRET,
        { expiresIn: "7d" }
      );

      res.json({
        success: true,
        token: token,
        admin: { id: account.id, email: account.email, role: "admin" }
      });
    } catch (err) {
      console.error("Admin login error:", err);
      res.status(500).json({ success: false, message: "Login failed" });
    }
  });

  // ============================================================
  // GET /api/vps-packages
  // ============================================================
  router.get("/vps-packages", async (req, res) => {
    try {
      const packages = await prisma.vPSPackage.findMany({
        where: { isActive: true },
        orderBy: { priceUsd: "asc" }
      });
      res.json({ success: true, data: packages });
    } catch (err) {
      res.status(500).json({ success: false, message: "Error fetching packages" });
    }
  });

  // ============================================================
  // Admin VPS Packages (Create, Read, Update, Delete)
  // ============================================================
  async function authenticateAdmin(req, res, next) {
    try {
      const auth = req.headers.authorization;
      if (!auth || !auth.startsWith("Bearer ")) return res.status(401).json({ success: false, message: "Auth required" });
      const token = auth.slice(7);
      const payload = jwt.verify(token, JWT_SECRET);
      
      const admin = await prisma.admin.findUnique({ where: { id: payload.id } });
      if (!admin) return res.status(403).json({ success: false, message: "Admin not found" });
      
      req.admin = admin;
      next();
    } catch (e) {
      res.status(401).json({ success: false, message: "Invalid token" });
    }
  }

  router.get("/admin/vps-packages", authenticateAdmin, async (req, res) => {
    try {
      const packages = await prisma.vPSPackage.findMany({ orderBy: { createdAt: "desc" } });
      res.json({ success: true, data: packages });
    } catch (err) { res.status(500).json({ success: false, message: "Error" }); }
  });

  router.post("/admin/vps-packages", authenticateAdmin, async (req, res) => {
    try {
      const pkg = await prisma.vPSPackage.create({ data: req.body });
      res.json({ success: true, data: pkg });
    } catch (err) { res.status(500).json({ success: false, message: "Error" }); }
  });

  router.patch("/admin/vps-packages/:id", authenticateAdmin, async (req, res) => {
    try {
      const pkg = await prisma.vPSPackage.update({ where: { id: Number(req.params.id) }, data: req.body });
      res.json({ success: true, data: pkg });
    } catch (err) { res.status(500).json({ success: false, message: "Error" }); }
  });

  router.delete("/admin/vps-packages/:id", authenticateAdmin, async (req, res) => {
    try {
      await prisma.vPSPackage.delete({ where: { id: Number(req.params.id) } });
      res.json({ success: true, message: "Deleted" });
    } catch (err) { res.status(500).json({ success: false, message: "Error" }); }
  });

  router.authenticateAdmin = authenticateAdmin;
  return router;
}

module.exports = createAdminRouter;
