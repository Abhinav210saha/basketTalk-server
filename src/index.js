import dotenv from "dotenv";
import express from "express";
import cors from "cors";
import { connectDB } from "./config/db.js";
import authRoutes from "./routes/authRoutes.js";
import productRoutes from "./routes/productRoutes.js";
import orderRoutes from "./routes/orderRoutes.js";
import riderRoutes from "./routes/riderRoutes.js";
import locationRoutes from "./routes/locationRoutes.js";
import bannerRoutes from "./routes/bannerRoutes.js";
import mainBannerRoutes from "./routes/mainBannerRoutes.js";
import categoryImageRoutes from "./routes/categoryImageRoutes.js";
import scrollerBannerRoutes from "./routes/scrollerBannerRoutes.js";
import quickAccessRoutes from "./routes/quickAccessRoutes.js";
import storeRoutes from "./routes/storeRoutes.js";
import inventoryRoutes from "./routes/inventoryRoutes.js";
import { razorpayPaymentLinkWebhook } from "./controllers/orderController.js";
import { errorHandler, notFound } from "./middleware/errorMiddleware.js";

dotenv.config();
connectDB();

const app = express();
const allowedOrigins = [
  process.env.CLIENT_URL || "http://localhost:5173",
  process.env.ADMIN_URL || "http://localhost:5174",
  process.env.STORE_PANEL_URL || "http://localhost:5175",
  process.env.RIDER_PANEL_URL || "http://localhost:5176",
  

];
app.use(
  cors({
    origin: allowedOrigins,
    credentials: true
  })
);
app.post("/api/orders/razorpay/webhook", express.raw({ type: "application/json" }), razorpayPaymentLinkWebhook);
app.use(express.json());

app.get("/api/health", (_req, res) => res.json({ ok: true }));
app.use("/api/auth", authRoutes);
app.use("/api/products", productRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/locations", locationRoutes);
app.use("/api/banners", bannerRoutes);
app.use("/api/main-banners", mainBannerRoutes);
app.use("/api/category-images", categoryImageRoutes);
app.use("/api/scroller-banners", scrollerBannerRoutes);
app.use("/api/quick-access", quickAccessRoutes);
app.use("/api/stores", storeRoutes);
app.use("/api/inventory", inventoryRoutes);
app.use("/api/riders", riderRoutes);

app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
