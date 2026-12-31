import express from "express";
import {
  createStore,
  deleteStore,
  getAllStores,
  getNearbyStore,
  updateStore,
  updateStoreManagerCredentials
} from "../controllers/storeController.js";
import { adminOnly, protect } from "../middleware/authMiddleware.js";
import { requireFields, validatePincode } from "../middleware/validateRequest.js";

const router = express.Router();

router.get("/", protect, adminOnly, getAllStores);
router.get("/nearby", getNearbyStore);
router.post(
  "/",
  protect,
  adminOnly,
  requireFields(["storeName", "city", "state", "pincode", "latitude", "longitude"], "body"),
  validatePincode("pincode", "body"),
  createStore
);
router.put("/:id", protect, adminOnly, updateStore);
router.put("/:id/manager-credentials", protect, adminOnly, updateStoreManagerCredentials);
router.delete("/:id", protect, adminOnly, deleteStore);

export default router;
