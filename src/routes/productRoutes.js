import express from "express";
import {
  createProduct,
  deleteProduct,
  getProducts,
  getProductsByUserLocation,
  searchProductsWithinStore,
  updateProduct
} from "../controllers/productController.js";
import { adminOnly, adminOrStoreManager, protect } from "../middleware/authMiddleware.js";
import { upload } from "../middleware/uploadMiddleware.js";

const router = express.Router();

router.get("/", getProducts);
router.get("/by-location", getProductsByUserLocation);
router.get("/search", searchProductsWithinStore);
router.post("/", protect, adminOrStoreManager, upload.single("image"), createProduct);
router.put("/:id", protect, adminOnly, upload.single("image"), updateProduct);
router.delete("/:id", protect, adminOnly, deleteProduct);

export default router;
