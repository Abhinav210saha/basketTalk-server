import express from "express";
import {
  addAddress,
  deleteAddress,
  getAddresses,
  login,
  loginRider,
  loginStoreManager,
  me,
  register,
  setDefaultAddress,
  setupAdmin
} from "../controllers/authController.js";
import { protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.post("/register", register);
router.post("/login", login);
router.post("/store-manager/login", loginStoreManager);
router.post("/rider/login", loginRider);
router.post("/setup-admin", setupAdmin);
router.get("/me", protect, me);
router.get("/addresses", protect, getAddresses);
router.post("/addresses", protect, addAddress);
router.delete("/addresses/:id", protect, deleteAddress);
router.put("/addresses/:id/default", protect, setDefaultAddress);

export default router;
