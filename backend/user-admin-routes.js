const express = require("express");
const bcrypt = require("bcryptjs");

/**
 * User Admin Routes
 * Mounted at /api/users in server.js
 * Requires adminRouter.authenticateAdmin middleware to have run first
 * (which sets req.admin)
 */
function createUserAdminRouter(prisma) {
  const router = express.Router();

  // ============================================================
  // Middleware — admin/manager only
  // ============================================================
  const requireAdmin = (req, res, next) => {
    if (!req.admin) {
      return res.status(401).json({
        success: false,
        message: "Admin authentication required"
      });
    }
    next();
  };

  // ============================================================
  // GET /api/users — list all users (passwordHash excluded)
  // ============================================================
  router.get("/", requireAdmin, async (req, res) => {
    try {
      const users = await prisma.user.findMany({
        orderBy: { createdAt: "desc" }
      });

      const safeUsers = users.map(({ passwordHash, ...u }) => u);
      res.json({ success: true, data: safeUsers });
    } catch (err) {
      console.error("List users error:", err);
      res.status(500).json({
        success: false,
        message: "Error fetching users"
      });
    }
  });

  // ============================================================
  // GET /api/users/:id — single user
  // ============================================================
  router.get("/:id", requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        return res.status(400).json({ success: false, message: "Invalid user ID" });
      }

      const user = await prisma.user.findUnique({ where: { id } });
      if (!user) {
        return res.status(404).json({ success: false, message: "User not found" });
      }

      const { passwordHash, ...safeUser } = user;
      res.json({ success: true, data: safeUser });
    } catch (err) {
      console.error("Get user error:", err);
      res.status(500).json({ success: false, message: "Error fetching user" });
    }
  });

  // ============================================================
  // POST /api/users — create a new user
  // ============================================================
  router.post("/", requireAdmin, async (req, res) => {
    try {
      const { name, email, password, role, tier } = req.body;

      if (!email || typeof email !== "string") {
        return res.status(400).json({ success: false, message: "Email is required" });
      }
      if (!password || password.length < 6) {
        return res.status(400).json({
          success: false,
          message: "Password must be at least 6 characters"
        });
      }

      const normalizedEmail = email.trim().toLowerCase();
      const existing = await prisma.user.findUnique({
        where: { email: normalizedEmail }
      });
      if (existing) {
        return res.status(400).json({
          success: false,
          message: "An account with this email already exists"
        });
      }

      const passwordHash = await bcrypt.hash(password, 10);
      const safeTier = ["free", "premium", "vip"].includes(tier) ? tier : "free";
      const safeRole = ["user", "manager", "admin"].includes(role) ? role : "user";

      const user = await prisma.user.create({
        data: {
          email: normalizedEmail,
          name: name ? String(name).trim() : null,
          passwordHash,
          role: safeRole,
          tier: safeTier,
          verified: safeTier === "premium" || safeTier === "vip"
        }
      });

      const { passwordHash: _, ...safeUser } = user;
      res.json({
        success: true,
        message: "User created successfully",
        data: safeUser
      });
    } catch (err) {
      console.error("Create user error:", err);
      res.status(500).json({
        success: false,
        message: "Error creating user"
      });
    }
  });

  // ============================================================
  // PATCH /api/users/:id — update user (any subset of fields)
  // ============================================================
  router.patch("/:id", requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        return res.status(400).json({ success: false, message: "Invalid user ID" });
      }

      const { name, email, password, role, tier } = req.body;
      const data = {};

      if (name !== undefined) {
        data.name = name === null ? null : String(name).trim();
      }

      if (email !== undefined) {
        if (typeof email !== "string" || !email.trim()) {
          return res.status(400).json({ success: false, message: "Invalid email" });
        }
        const normalizedEmail = email.trim().toLowerCase();

        const clash = await prisma.user.findFirst({
          where: {
            email: normalizedEmail,
            NOT: { id }
          }
        });
        if (clash) {
          return res.status(400).json({
            success: false,
            message: "That email is already registered"
          });
        }
        data.email = normalizedEmail;
      }

      if (password !== undefined && password !== "") {
        if (password.length < 6) {
          return res.status(400).json({
            success: false,
            message: "Password must be at least 6 characters"
          });
        }
        data.passwordHash = await bcrypt.hash(password, 10);
      }

      if (role !== undefined) {
        if (!["user", "manager", "admin"].includes(role)) {
          return res.status(400).json({ success: false, message: "Invalid role" });
        }
        data.role = role;
      }

      if (tier !== undefined) {
        if (!["free", "premium", "vip"].includes(tier)) {
          return res.status(400).json({ success: false, message: "Invalid tier" });
        }
        data.tier = tier;
        data.verified = tier === "premium" || tier === "vip";
      }

      if (Object.keys(data).length === 0) {
        return res.status(400).json({ success: false, message: "Nothing to update" });
      }

      const user = await prisma.user.update({ where: { id }, data });
      const { passwordHash, ...safeUser } = user;

      res.json({
        success: true,
        message: "User updated successfully",
        data: safeUser
      });
    } catch (err) {
      if (err.code === "P2025") {
        return res.status(404).json({ success: false, message: "User not found" });
      }
      console.error("Update user error:", err);
      res.status(500).json({
        success: false,
        message: "Error updating user"
      });
    }
  });

  // ============================================================
  // DELETE /api/users/:id — remove user
  // ============================================================
  router.delete("/:id", requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) {
        return res.status(400).json({ success: false, message: "Invalid user ID" });
      }

      // Prevent self-delete
      if (req.admin && req.admin.id === id) {
        return res.status(400).json({
          success: false,
          message: "You cannot delete your own account"
        });
      }

      // Check user exists
      const user = await prisma.user.findUnique({ where: { id } });
      if (!user) {
        return res.status(404).json({ success: false, message: "User not found" });
      }

      console.log("[DELETE-USER] Starting deletion for user ID " + id + " (" + user.email + ")");

      // Use raw SQL transaction to bypass all FK constraints
      const result = await prisma.$transaction(async function(tx) {
        // 1. Get all order IDs for this user
        const orders = await tx.$queryRawUnsafe(
          "SELECT id FROM \"Order\" WHERE \"userId\" = " + id
        );
        const orderIds = orders.map(function(o) { return o.id; });
        console.log("[DELETE-USER] Found " + orderIds.length + " orders");

        // 2. Delete payments for those orders
        if (orderIds.length > 0) {
          const orderIdList = orderIds.join(",");
          const paymentsDel = await tx.$executeRawUnsafe(
            "DELETE FROM \"Payment\" WHERE \"orderId\" IN (" + orderIdList + ")"
          );
          console.log("[DELETE-USER] Deleted " + paymentsDel + " payments");
        }

        // 3. Delete orders
        const ordersDel = await tx.$executeRawUnsafe(
          "DELETE FROM \"Order\" WHERE \"userId\" = " + id
        );
        console.log("[DELETE-USER] Deleted " + ordersDel + " orders");

        // 4. Delete tickets
        const ticketsDel = await tx.$executeRawUnsafe(
          "DELETE FROM \"Ticket\" WHERE \"userId\" = " + id
        );
        console.log("[DELETE-USER] Deleted " + ticketsDel + " tickets");

        // 5. Delete OTP codes (by email)
        const otpsDel = await tx.$executeRawUnsafe(
          "DELETE FROM \"OtpCode\" WHERE email = '" + user.email.replace(/'/g, "''") + "'"
        );
        console.log("[DELETE-USER] Deleted " + otpsDel + " OTP codes");

        // 6. Delete email logs (by email)
        const emailLogsDel = await tx.$executeRawUnsafe(
          "DELETE FROM \"EmailLog\" WHERE \"toEmail\" = '" + user.email.replace(/'/g, "''") + "'"
        );
        console.log("[DELETE-USER] Deleted " + emailLogsDel + " email logs");

        // 7. Finally delete the user
        const userDel = await tx.$executeRawUnsafe(
          "DELETE FROM \"User\" WHERE id = " + id
        );
        console.log("[DELETE-USER] Deleted " + userDel + " user");

        return { ordersDel: ordersDel, ticketsDel: ticketsDel };
      });

      console.log("[DELETE-USER] SUCCESS - User " + user.email + " deleted");
      res.json({
        success: true,
        message: "User deleted successfully (" + result.ordersDel + " orders, " + result.ticketsDel + " tickets removed)"
      });
    } catch (err) {
      console.error("[DELETE-USER] FAILED for user " + req.params.id + ":", err);
      res.status(500).json({
        success: false,
        message: "Error deleting user: " + err.message
      });
    }
  });;

  return router;
}

module.exports = createUserAdminRouter;
