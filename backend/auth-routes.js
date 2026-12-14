const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { Resend } = require("resend");

let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) JWT_SECRET = "change-me-in-env";
let RESEND_API_KEY = process.env.RESEND_API_KEY;
let EMAIL_FROM = process.env.EMAIL_FROM;
if (!EMAIL_FROM) EMAIL_FROM = "IMAXZONE <onboarding@resend.dev>";
let resendClient = null;
if (RESEND_API_KEY) resendClient = new Resend(RESEND_API_KEY);

function escapeHtml(s) {
  let val = s;
  if (val === undefined) val = "";
  if (val === null) val = "";
  return String(val).replace(/[&<>"']/g, function(c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}

function generateOTP() {
  return String(crypto.randomInt(100000, 999999));
}

function createAuthRouter(prisma) {
  const router = express.Router();

  router.post("/auth/signup/send-otp", async (req, res) => {
    try {
      const body = req.body || {};
      const email = body.email;
      const name = body.name;
      if (!email) return res.status(400).json({ success: false, message: "Email required" });
      const normalizedEmail = email.trim().toLowerCase();
      const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
      if (existing) return res.status(400).json({ success: false, message: "Account already exists" });
      await prisma.otpCode.deleteMany({ where: { email: normalizedEmail, purpose: "signup" } });
      const code = generateOTP();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
      await prisma.otpCode.create({ data: { email: normalizedEmail, code, purpose: "signup", expiresAt } });
      try {
        const emailSvc = require("./email-service");
        await emailSvc.sendOTPEmail(normalizedEmail, code, "signup", name);
      } catch (e) { console.warn("OTP email failed:", e.message); }
      res.json({ success: true, message: "Code sent to " + normalizedEmail });
    } catch (err) {
      console.error("signup send-otp error:", err);
      res.status(500).json({ success: false, message: err.message || "Failed to send code" });
    }
  });

  router.post("/auth/signup/verify-otp", async (req, res) => {
    try {
      const body = req.body || {};
      const email = body.email;
      const code = body.code;
      if (!email || !code) return res.status(400).json({ success: false, message: "Email and code required" });
      const normalizedEmail = email.trim().toLowerCase();
      const record = await prisma.otpCode.findFirst({ where: { email: normalizedEmail, purpose: "signup" }, orderBy: { createdAt: "desc" } });
      if (!record) return res.status(400).json({ success: false, message: "No code found. Request a new one." });
      if (new Date() > record.expiresAt) return res.status(400).json({ success: false, message: "Code expired. Request a new one." });
      if (record.code !== String(code).trim()) return res.status(400).json({ success: false, message: "Invalid code" });
      const signupToken = jwt.sign({ email: normalizedEmail, purpose: "signup", verified: true }, JWT_SECRET, { expiresIn: "15m" });
      res.json({ success: true, signupToken, message: "Verified" });
    } catch (err) {
      console.error("verify-otp error:", err);
      res.status(500).json({ success: false, message: "Verification failed" });
    }
  });

  router.post("/auth/signup", async (req, res) => {
    try {
      const body = req.body || {};
      const password = body.password;
      const signupToken = body.signupToken;
      const name = body.name;
      if (!signupToken) return res.status(400).json({ success: false, message: "Signup session required" });
      if (!password || password.length < 6) return res.status(400).json({ success: false, message: "Password min 6 chars" });
      let payload;
      try { payload = jwt.verify(signupToken, JWT_SECRET); } catch (e) { return res.status(401).json({ success: false, message: "Session expired" }); }
      if (payload.purpose !== "signup" || !payload.verified) return res.status(401).json({ success: false, message: "Invalid session" });
      const email = payload.email;
      const existing = await prisma.user.findUnique({ where: { email } });
      if (existing) return res.status(400).json({ success: false, message: "Account exists" });
      const passwordHash = await bcrypt.hash(password, 10);
      let safeName = null;
      if (name) safeName = String(name).trim();
      const user = await prisma.user.create({ data: { email, name: safeName, passwordHash, role: "user", tier: "free", verified: false } });
      await prisma.otpCode.deleteMany({ where: { email, purpose: "signup" } });

      try {
        const emailSvc = require("./email-service");
        await emailSvc.sendWelcomeEmail(user);
        console.log("[Auth] Welcome email sent to:", user.email);
      } catch (emailErr) {
        console.warn("[Auth] Welcome email failed:", emailErr.message);
      }

      
      const token = jwt.sign({ id: user.id, email: user.email, type: "user" }, JWT_SECRET, { expiresIn: "7d" });
      const safeUser = { id: user.id, email: user.email, name: user.name, role: user.role, tier: user.tier, verified: user.verified, createdAt: user.createdAt, updatedAt: user.updatedAt };
      res.json({ success: true, token, user: safeUser });
    } catch (err) {
      console.error("signup error:", err);
      res.status(500).json({ success: false, message: "Signup failed" });
    }
  });

  router.post("/auth/login/verify-password", async (req, res) => {
    try {
      const body = req.body || {};
      const email = body.email;
      const password = body.password;
      if (!email || !password) return res.status(400).json({ success: false, message: "Email and password required" });
      const normalizedEmail = email.trim().toLowerCase();
      const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
      if (!user) return res.status(401).json({ success: false, message: "Invalid credentials" });
      const ok = await bcrypt.compare(password, user.passwordHash);
      if (!ok) return res.status(401).json({ success: false, message: "Invalid credentials" });
      await prisma.otpCode.deleteMany({ where: { email: normalizedEmail, purpose: "login" } });
      const code = generateOTP();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
      await prisma.otpCode.create({ data: { email: normalizedEmail, code, purpose: "login", expiresAt } });
      try {
        const emailSvc = require("./email-service");
        await emailSvc.sendOTPEmail(normalizedEmail, code, "login", user.name);
      } catch (e) { console.warn("Login OTP email failed:", e.message); }
      const loginToken = jwt.sign({ email: normalizedEmail, purpose: "login" }, JWT_SECRET, { expiresIn: "10m" });
      res.json({ success: true, loginToken, message: "Code sent" });
    } catch (err) {
      console.error("login verify-password error:", err);
      res.status(500).json({ success: false, message: "Login failed" });
    }
  });

  router.post("/auth/login", async (req, res) => {
    try {
      const body = req.body || {};
      const loginToken = body.loginToken;
      const code = body.code;
      if (!loginToken || !code) return res.status(400).json({ success: false, message: "Session and code required" });
      let payload;
      try { payload = jwt.verify(loginToken, JWT_SECRET); } catch (e) { return res.status(401).json({ success: false, message: "Session expired" }); }
      if (payload.purpose !== "login") return res.status(401).json({ success: false, message: "Invalid session" });
      const email = payload.email;
      const record = await prisma.otpCode.findFirst({ where: { email, purpose: "login" }, orderBy: { createdAt: "desc" } });
      if (!record) return res.status(400).json({ success: false, message: "No code found" });
      if (new Date() > record.expiresAt) return res.status(400).json({ success: false, message: "Code expired" });
      if (record.code !== String(code).trim()) return res.status(400).json({ success: false, message: "Invalid code" });
      const user = await prisma.user.findUnique({ where: { email } });
      if (!user) return res.status(404).json({ success: false, message: "User not found" });
      await prisma.otpCode.deleteMany({ where: { email, purpose: "login" } });
      const token = jwt.sign({ id: user.id, email: user.email, type: "user" }, JWT_SECRET, { expiresIn: "7d" });
      const safeUser = { id: user.id, email: user.email, name: user.name, role: user.role, tier: user.tier, verified: user.verified, createdAt: user.createdAt, updatedAt: user.updatedAt };
      res.json({ success: true, token, user: safeUser });
    } catch (err) {
      console.error("login error:", err);
      res.status(500).json({ success: false, message: "Login failed" });
    }
  });

  router.get("/auth/me", async (req, res) => {
    try {
      const auth = req.headers.authorization;
      let token = null;
      if (auth && auth.startsWith("Bearer ")) token = auth.slice(7);
      if (!token) return res.status(401).json({ success: false, message: "No token" });
      let payload;
      try { payload = jwt.verify(token, JWT_SECRET); } catch (e) { return res.status(401).json({ success: false, message: "Invalid token" }); }
      const user = await prisma.user.findUnique({ where: { id: payload.id } });
      if (!user) return res.status(404).json({ success: false, message: "Not found" });
      const safeUser = { id: user.id, email: user.email, name: user.name, role: user.role, tier: user.tier, verified: user.verified, createdAt: user.createdAt, updatedAt: user.updatedAt };
      res.json({ success: true, data: safeUser });
    } catch (err) { res.status(500).json({ success: false, message: "Failed" }); }
  });

  router.post("/contact", async (req, res) => {
    try {
      const { name, email, message } = req.body || {};
      if (!name || !email || !message) return res.status(400).json({ success: false, message: "All required" });
      const emailSvc = require("./email-service");
      await emailSvc.sendContactMessage(name, email, message);
      res.json({ success: true, message: "Sent" });
    } catch (err) { res.status(500).json({ success: false, message: "Failed" }); }
  });

  return router;
}
module.exports = createAuthRouter;