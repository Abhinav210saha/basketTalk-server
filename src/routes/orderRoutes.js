import express from "express";
import {
  allOrders,
  assignOrderRider,
  confirmOrderDeliveryWithOtp,
  createCodPaymentLink,
  createOrder,
  createRazorpayOrder,
  getOrderTrackingMeta,
  myOrders,
  riderCollectionSummary,
  respondToOrderAssignment,
  submitOrderRatings,
  storeSalesAnalytics,
  updateOrderPaymentStatus,
  updateOrderStatus,
  verifyPaymentAndCreateOrder
} from "../controllers/orderController.js";
import { adminOrStoreManager, adminStoreOrRider, protect, riderOnly } from "../middleware/authMiddleware.js";

const router = express.Router();

router.post("/", protect, createOrder);
router.post("/create-razorpay-order", protect, createRazorpayOrder);
router.post("/verify-payment", protect, verifyPaymentAndCreateOrder);
router.post("/:id/ratings", protect, submitOrderRatings);
router.get("/my", protect, myOrders);
router.get("/:id/tracking", protect, getOrderTrackingMeta);
router.get("/analytics/store-sales", protect, adminOrStoreManager, storeSalesAnalytics);
router.get("/analytics/rider-collections", protect, adminStoreOrRider, riderCollectionSummary);
router.get("/", protect, adminStoreOrRider, allOrders);
router.put("/:id/status", protect, adminStoreOrRider, updateOrderStatus);
router.put("/:id/payment-status", protect, adminOrStoreManager, updateOrderPaymentStatus);
router.put("/:id/assign-rider", protect, adminOrStoreManager, assignOrderRider);
router.post("/:id/assignment-response", protect, riderOnly, respondToOrderAssignment);
router.post("/:id/confirm-delivery", protect, riderOnly, confirmOrderDeliveryWithOtp);
router.post("/:id/cod-payment-link", protect, adminStoreOrRider, createCodPaymentLink);

export default router;
