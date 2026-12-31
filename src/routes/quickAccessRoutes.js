import express from "express";
import {
  createQuickAccessItem,
  deleteQuickAccessItem,
  getAllQuickAccessItems,
  getQuickAccessItems,
  toggleQuickAccessItem,
  updateQuickAccessItem
} from "../controllers/quickAccessController.js";
import { adminOnly, protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.get("/", getQuickAccessItems);
router.get("/all", protect, adminOnly, getAllQuickAccessItems);
router.post("/", protect, adminOnly, createQuickAccessItem);
router.put("/:id", protect, adminOnly, updateQuickAccessItem);
router.put("/:id/toggle", protect, adminOnly, toggleQuickAccessItem);
router.delete("/:id", protect, adminOnly, deleteQuickAccessItem);

export default router;
