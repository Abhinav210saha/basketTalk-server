import express from "express";
import { getAllMainBanners, getMainBanners, toggleMainBanner, upsertMainBanner } from "../controllers/mainBannerController.js";
import { adminOnly, protect } from "../middleware/authMiddleware.js";
import { upload } from "../middleware/uploadMiddleware.js";

const router = express.Router();

router.get("/", getMainBanners);
router.get("/all", protect, adminOnly, getAllMainBanners);
router.put("/:slot", protect, adminOnly, upload.single("image"), upsertMainBanner);
router.put("/:slot/toggle", protect, adminOnly, toggleMainBanner);

export default router;
