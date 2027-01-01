import express from "express";
import {
  addAddress,
  changeMyPassword,
  deleteMyAccount,
  deleteAddress,
  getAddresses,
  login,
  loginRider,
  loginStoreManager,
  me,
  register,
  requestPasswordReset,
  resetPassword,
  setDefaultAddress,
  setupAdmin
} from "../controllers/authController.js";
import { protect } from "../middleware/authMiddleware.js";
import asyncHandler from "../utils/asyncHandler.js";

const router = express.Router();

router.post("/register", register);
router.post("/login", login);
router.post("/password/forgot", asyncHandler(requestPasswordReset));
router.post("/password/reset", asyncHandler(resetPassword));
router.post("/store-manager/login", loginStoreManager);
router.post("/rider/login", loginRider);
router.post("/setup-admin", setupAdmin);
router.get("/me", protect, me);
router.get("/addresses", protect, getAddresses);
router.put("/password", protect, asyncHandler(changeMyPassword));
router.delete("/account", protect, asyncHandler(deleteMyAccount));
router.post("/addresses", protect, addAddress);
router.delete("/addresses/:id", protect, deleteAddress);
router.put("/addresses/:id/default", protect, setDefaultAddress);

export default router;
