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
import settingsRoutes from "./routes/settingsRoutes.js";

const app = express();

app.use(helmet());

// Response compression (gzip/deflate/br) before routes.
app.use(compression());

app.use(
  cors({
    origin: true,
    credentials: true,
  })
);

app.use(express.json());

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
app.use("/api/settings", settingsRoutes);

export default app;