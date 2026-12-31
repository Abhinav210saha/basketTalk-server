import express from "express";
import {
  createScrollerBanner,
  deleteScrollerBanner,
  getAllScrollerBanners,
  getScrollerBanners,
  toggleScrollerBanner,
  updateScrollerBanner
} from "../controllers/scrollerBannerController.js";
import { adminOnly, protect } from "../middleware/authMiddleware.js";
import { upload } from "../middleware/uploadMiddleware.js";

const router = express.Router();

router.get("/", getScrollerBanners);
router.get("/all", protect, adminOnly, getAllScrollerBanners);
router.post("/", protect, adminOnly, upload.single("image"), createScrollerBanner);
router.put("/:id", protect, adminOnly, upload.single("image"), updateScrollerBanner);
router.put("/:id/toggle", protect, adminOnly, toggleScrollerBanner);
router.delete("/:id", protect, adminOnly, deleteScrollerBanner);

export default router;
