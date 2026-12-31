import express from "express";
import { createRider, getRiders, updateRider } from "../controllers/riderController.js";
import { adminOrStoreManager, protect } from "../middleware/authMiddleware.js";

const router = express.Router();

router.use(protect, adminOrStoreManager);
router.get("/", getRiders);
router.post("/", createRider);
router.put("/:id", updateRider);

export default router;
