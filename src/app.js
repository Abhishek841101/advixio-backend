import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import compression from "compression";

import adminRoutes from "./routes/adminRoutes.js";
import adminCategoryRoutes from "./routes/adminCategoryRoutes.js";

import authRoutes from "./routes/authRoutes.js";
import productRoutes from "./routes/productRoutes.js";
import categoryRoutes from "./routes/categoryRoutes.js";
import blogRoutes from "./routes/blogRoutes.js";
import supplierRoutes from "./routes/supplierRoutes.js";
import enquiryRoutes from "./routes/enquiryRoutes.js";
import leadRoutes from "./routes/leadRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import settingsRoutes from "./routes/settingsRoutes.js";

const app = express();

// Needed for secure cookies/rate-limits when running behind nginx/proxy.
app.set("trust proxy", 1);

app.use(helmet());

// Response compression (gzip/deflate/br) before routes.
app.use(compression());

// Only the configured frontend origin(s) may call the API with credentials.
// CLIENT_URL accepts a comma-separated list; localhost defaults cover local dev.
const allowedOrigins = new Set(
  (
    process.env.CLIENT_URL ||
    "http://localhost:3000,http://localhost:3100,http://127.0.0.1:3000"
  )
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean)
);

app.use(
  cors({
    origin(origin, callback) {
      // Same-origin/proxy and server-to-server requests send no Origin header.
      if (!origin || allowedOrigins.has(origin.replace(/\/+$/, ""))) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
  })
);

app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true, limit: "2mb" }));

app.use(morgan("dev"));

// ==========================================
// HEALTH CHECK
// ==========================================

app.get("/api/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Advixio API is running",
  });
});

// ==========================================
// ADMIN ROUTES
// ==========================================

app.use("/api/admin", adminRoutes);

// Category Management (Protected)
app.use("/api/admin/categories", adminCategoryRoutes);

// ==========================================
// PUBLIC ROUTES
// ==========================================

app.use("/api/categories", categoryRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/products", productRoutes);
app.use("/api/suppliers", supplierRoutes);
app.use("/api/blogs", blogRoutes);
app.use("/api/enquiries", enquiryRoutes);
app.use("/api/leads", leadRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/settings", settingsRoutes);

// Global error handler (keeps CORS headers on errors)
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);

  const isPayloadTooLarge =
    error?.type === "entity.too.large" || error?.status === 413;
  const isFileTooLarge = error?.code === "LIMIT_FILE_SIZE";

  if (isPayloadTooLarge || isFileTooLarge) {
    return res.status(413).json({
      success: false,
      message: "Upload is too large. Maximum allowed size is 50MB.",
    });
  }

  console.error("Unhandled API error:", error);
  return res.status(500).json({
    success: false,
    message: "Internal server error.",
  });
});

export default app;