import express from "express";
import { getAllCategoryImages, getCategoryImages, upsertCategoryImage } from "../controllers/categoryImageController.js";
import { adminOnly, protect } from "../middleware/authMiddleware.js";
import { upload } from "../middleware/uploadMiddleware.js";

const router = express.Router();

router.get("/", getCategoryImages);
router.get("/admin", protect, adminOnly, getAllCategoryImages);
router.put("/:slug", protect, adminOnly, upload.single("image"), upsertCategoryImage);

export default router;
