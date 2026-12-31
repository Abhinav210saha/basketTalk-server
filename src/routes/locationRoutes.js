import express from "express";
import { addLocation, checkPincode, getLocations, toggleLocation } from "../controllers/locationController.js";
import { adminOnly, protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.get("/check/:pincode", checkPincode);
router.get("/", protect, adminOnly, getLocations);
router.post("/", protect, adminOnly, addLocation);
router.put("/:id/toggle", protect, adminOnly, toggleLocation);

export default router;
