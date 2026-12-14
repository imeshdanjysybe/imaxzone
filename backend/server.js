require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const { PrismaClient } = require("@prisma/client");

// Routers
const createAdminRouter = require("./admin-routes");
const createAuthRouter = require("./auth-routes");
const createUserAdminRouter = require("./user-admin-routes");
const createServiceRouter = require("./service-routes");
const createOrderRouter = require("./order-routes");
const createPaymentRouter = require("./payment-routes");
const createInvoiceRouter = require("./invoice-routes");
const createTicketRouter = require("./ticket-routes");
const createTelegramRouter = require("./telegram-routes");
const createContactRouter = require("./contact-routes");

const app = express();
const prisma = new PrismaClient();
const PORT = process.env.PORT || 5000;

// ==================== TRUST PROXY (For Nginx) ====================
app.set("trust proxy", 1);

// ==================== MIDDLEWARE ====================
app.use(helmet());
app.use(cors());

// JSON parser for most requests
app.use(express.json({ limit: "1mb" }));

// URL-encoded parser for PayHere webhook (form-data)
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// ==================== RATE LIMITING ====================
// ආරක්ෂාව සඳහා: විනාඩි 15කට උපරිම request 100ක් පමණි
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, 
  max: 100, 
  message: { success: false, message: "Too many requests from this IP, please try again after 15 minutes" },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use("/api/", apiLimiter);

// ==================== ROUTER FACTORIES ====================

const adminRouter = createAdminRouter(prisma);

// ==================== ROUTE REGISTRATION ====================

// 1. Auth routes (public)
app.use("/api", createAuthRouter(prisma));

// 2. Admin + VPS routes
app.use("/api", adminRouter);

// 3. Service routes (projects)
app.use("/api", createServiceRouter(prisma, adminRouter.authenticateAdmin));

// 4. Order routes (manual order system)
app.use("/api", createOrderRouter(prisma));

// 5. Payment routes (PayHere)
app.use("/api", createPaymentRouter(prisma));

// 6. Invoice routes (PDF)
app.use("/api", createInvoiceRouter(prisma));
app.use("/api", createTicketRouter(prisma));

// 7. Telegram Webhook routes
app.use("/api", createTelegramRouter(prisma));

// 8. User management routes (admin protected)
app.use("/api/users", adminRouter.authenticateAdmin);
app.use("/api/users", createUserAdminRouter(prisma));

// 9. Contact routes 
app.use("/api", createContactRouter(prisma));

// ==================== HEALTH & TEST ====================

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Welcome to IMAXZONE API",
    version: "1.0.0"
  });
});

app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    status: "online",
    service: "IMAXZONE Backend"
  });
});

// Database test
app.get("/api/db-test", async (req, res) => {
  try {
    const result = await prisma.$queryRawUnsafe("SELECT NOW() as current_time");
    res.json({
      success: true,
      message: "Database connected!",
      time: result[0].current_time
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({
      success: false,
      message: "Database connection failed"
    });
  }
});

// ==================== 404 & ERROR HANDLERS ====================

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "API route not found"
  });
});

app.use((err, req, res, next) => {
  console.error("Server error:", err.message);
  res.status(500).json({
    success: false,
    message: "Internal server error"
  });
});

// ==================== START SERVER ====================

app.listen(PORT, "0.0.0.0", () => {
  console.log("IMAXZONE API running on port " + PORT);
});
