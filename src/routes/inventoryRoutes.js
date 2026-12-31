import express from "express";
import {
  assignProductToStore,
  bulkInventoryUpload,
  getInventoryMatrix,
  getStoreInventory,
  lowStockProducts,
  removeProductFromStore,
  updateInventoryPricing,
  updateInventoryStock
} from "../controllers/inventoryController.js";
import { adminOrStoreManager, protect } from "../middleware/authMiddleware.js";
import { requireFields } from "../middleware/validateRequest.js";

const router = express.Router();

router.get("/", protect, adminOrStoreManager, getStoreInventory);
router.get("/matrix", protect, adminOrStoreManager, getInventoryMatrix);
router.get("/low-stock", protect, adminOrStoreManager, lowStockProducts);
router.post(
  "/assign",
  protect,
  adminOrStoreManager,
  requireFields(["productId", "price"], "body"),
  assignProductToStore
);
router.patch("/:id/stock", protect, adminOrStoreManager, updateInventoryStock);
router.patch("/:id/pricing", protect, adminOrStoreManager, updateInventoryPricing);
router.post("/bulk-upload", protect, adminOrStoreManager, requireFields(["items"], "body"), bulkInventoryUpload);
router.delete("/:id", protect, adminOrStoreManager, removeProductFromStore);

export default router;
