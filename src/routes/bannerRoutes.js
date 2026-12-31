import express from "express";
import { createBanner, deleteBanner, getAllBanners, getBanners, toggleBanner, updateBanner } from "../controllers/bannerController.js";
import { adminOnly, protect } from "../middleware/authMiddleware.js";
import { upload } from "../middleware/uploadMiddleware.js";

const router = express.Router();

router.get("/", getBanners);
router.get("/all", protect, adminOnly, getAllBanners);
router.post("/", protect, adminOnly, upload.single("image"), createBanner);
router.put("/:id", protect, adminOnly, upload.single("image"), updateBanner);
router.put("/:id/toggle", protect, adminOnly, toggleBanner);
router.delete("/:id", protect, adminOnly, deleteBanner);

export default router;
