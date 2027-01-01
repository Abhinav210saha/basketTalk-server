import express from "express";
import { createRider, getRiders, riderHeartbeat, updateMyRiderStatus, updateRider } from "../controllers/riderController.js";
import { adminOrStoreManager, protect, riderOnly } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(protect);
router.put("/me/status", riderOnly, updateMyRiderStatus);
router.put("/me/heartbeat", riderOnly, riderHeartbeat);
router.use(adminOrStoreManager);
router.get("/", getRiders);
router.post("/", createRider);
router.put("/:id", updateRider);

export default router;