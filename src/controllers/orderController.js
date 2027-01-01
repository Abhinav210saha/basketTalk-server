import crypto from "crypto";
import mongoose from "mongoose";
import Order from "../models/Order.js";
import OrderItemRating from "../models/OrderItemRating.js";
import Rider from "../models/Rider.js";
import ServiceLocation from "../models/ServiceLocation.js";
import asyncHandler from "../utils/asyncHandler.js";
import ApiError from "../utils/ApiError.js";
import {
  applyInventoryStockUpdates,
  prepareOrderInventoryItems,
  resolveStoreForRequest
} from "../services/inventoryService.js";

const DEFAULT_ADMIN_WHATSAPP = "6202173133";
const FREE_DELIVERY_THRESHOLD = 99;
const STANDARD_DELIVERY_FEE = 25;
const NOMINATIM_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const geocodeCache = new Map();

const normalizeNumber = (value = "") => value.replace(/\D/g, "");
const parseCoordinate = (value, type) => {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  if (type === "lat" && (num < -90 || num > 90)) return null;
  if (type === "lng" && (num < -180 || num > 180)) return null;
  return num;
};

const toRad = (value) => (Number(value) * Math.PI) / 180;
const haversineKm = (lat1, lon1, lat2, lon2) => {
  const aLat = parseCoordinate(lat1, "lat");
  const aLng = parseCoordinate(lon1, "lng");
  const bLat = parseCoordinate(lat2, "lat");
  const bLng = parseCoordinate(lon2, "lng");
  if (aLat === null || aLng === null || bLat === null || bLng === null) return null;

  const R = 6371;
  const dLat = toRad(bLat - aLat);
  const dLon = toRad(bLng - aLng);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLon / 2) ** 2;
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
};

const parseDurationSeconds = (value = "") => {
  const match = String(value || "").match(/^(\d+(?:\.\d+)?)s$/);
  if (!match) return null;
  const sec = Number(match[1]);
  return Number.isFinite(sec) ? sec : null;
};

const normalizeAddressForGeocode = (value = "") => String(value || "").replace(/\s+/g, " ").trim();
const generateDeliveryOtp = () => String(Math.floor(1000 + Math.random() * 9000));
const normalizeCollectionMode = (value = "") => {
  const mode = String(value || "").trim().toLowerCase();
  return ["cash", "online"].includes(mode) ? mode : "";
};

const serializeOrderForRole = (order, role) => {
  const serialized = order?.toObject ? order.toObject() : { ...order };
  if (role === "rider") delete serialized.deliveryOtp;
  return serialized;
};

const buildRouteMapUrl = ({ originLat, originLng, destLat, destLng }) => {
  if ([originLat, originLng, destLat, destLng].some((v) => v === null)) return "";
  return `https://www.google.com/maps/dir/?api=1&origin=${originLat},${originLng}&destination=${destLat},${destLng}&travelmode=driving`;
};

const fallbackTrackingEstimate = ({ order, distanceKm }) => {
  const status = String(order?.status || "").toLowerCase();
  const fallbackDistance = Number(order?.store?.deliveryRadius || 6) / 2;
  const travelDistance = Number.isFinite(distanceKm) ? Math.max(0.4, distanceKm) : fallbackDistance;
  const prepByStatus = {
    placed: 14,
    preparing: 8,
    out_for_delivery: 0,
    confirmed: 8,
    shipped: 0
  };
  const travelMinutes = Math.max(3, Math.ceil((travelDistance / 22) * 60));
  const startedAt = new Date(order?.createdAt || Date.now()).getTime();
  const elapsed = Number.isFinite(startedAt) ? Math.max(0, (Date.now() - startedAt) / (1000 * 60)) : 0;

  if (status === "out_for_delivery" || status === "shipped") {
    return Math.max(2, Math.min(45, Math.ceil(travelMinutes * 0.9)));
  }

  const baseline = Math.max(4, travelMinutes + (prepByStatus[status] || 8));
  return Math.max(2, Math.min(60, Math.ceil(baseline - elapsed)));
};

const fetchTrafficAwareRoute = async ({ originLat, originLng, destLat, destLng }) => {
  const key = process.env.GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_SERVER_KEY || "";
  if (!key) return null;
  try {
    const response = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask": "routes.duration,routes.staticDuration,routes.distanceMeters"
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: originLat, longitude: originLng } } },
        destination: { location: { latLng: { latitude: destLat, longitude: destLng } } },
        travelMode: "DRIVE",
        routingPreference: "TRAFFIC_AWARE",
        departureTime: new Date().toISOString()
      })
    });

    if (!response.ok) return null;
    const payload = await response.json().catch(() => ({}));
    const route = Array.isArray(payload?.routes) ? payload.routes[0] : null;
    if (!route) return null;

    const distanceMeters = Number(route.distanceMeters || 0);
    const durationSeconds = parseDurationSeconds(route.duration);
    const staticDurationSeconds = parseDurationSeconds(route.staticDuration);
    const distanceKm = Number.isFinite(distanceMeters) && distanceMeters > 0 ? distanceMeters / 1000 : null;
    const etaMinutes = Number.isFinite(durationSeconds) ? Math.max(1, Math.ceil(durationSeconds / 60)) : null;

    return {
      source: "google_routes",
      distanceKm,
      etaMinutes,
      durationInTrafficMinutes: Number.isFinite(durationSeconds) ? Math.max(1, Math.ceil(durationSeconds / 60)) : null,
      durationStaticMinutes: Number.isFinite(staticDurationSeconds) ? Math.max(1, Math.ceil(staticDurationSeconds / 60)) : null
    };
  } catch {
    return null;
  }
};

const fetchOsrmRoute = async ({ originLat, originLng, destLat, destLng }) => {
  const endpoint = `https://router.project-osrm.org/route/v1/driving/${originLng},${originLat};${destLng},${destLat}?overview=false&alternatives=false&steps=false`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);

  try {
    const response = await fetch(endpoint, {
      signal: controller.signal,
      headers: {
        "User-Agent": "GrowCityClub/1.0 (tracking)"
      }
    });
    if (!response.ok) return null;

    const payload = await response.json().catch(() => ({}));
    const route = Array.isArray(payload?.routes) ? payload.routes[0] : null;
    if (!route) return null;

    const distanceMeters = Number(route.distance || 0);
    const durationSeconds = Number(route.duration || 0);
    const distanceKm = Number.isFinite(distanceMeters) && distanceMeters > 0 ? distanceMeters / 1000 : null;
    const etaMinutes = Number.isFinite(durationSeconds) && durationSeconds > 0 ? Math.max(1, Math.ceil(durationSeconds / 60)) : null;

    return {
      source: "osrm_public",
      distanceKm,
      etaMinutes,
      durationInTrafficMinutes: etaMinutes,
      durationStaticMinutes: etaMinutes
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
};

const geocodeAddressWithNominatim = async (rawAddress = "", { nearLat = null, nearLng = null } = {}) => {
  const address = normalizeAddressForGeocode(rawAddress);
  if (!address) return null;

  const cacheEntry = geocodeCache.get(address);
  if (cacheEntry && cacheEntry.expiresAt > Date.now()) {
    return cacheEntry.value;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  const emailHint = String(process.env.NOMINATIM_EMAIL || "").trim();

  try {
    const query = new URLSearchParams({
      format: "jsonv2",
      limit: "3",
      countrycodes: "in",
      q: address
    });
    if (emailHint) query.set("email", emailHint);

    const response = await fetch(`https://nominatim.openstreetmap.org/search?${query.toString()}`, {
      signal: controller.signal,
      headers: {
        "User-Agent": "GrowCityClub/1.0 (support@growcityclub.local)"
      }
    });
    if (!response.ok) return null;

    const payload = await response.json().catch(() => []);
    const candidates = (Array.isArray(payload) ? payload : [])
      .map((hit) => ({
        latitude: parseCoordinate(hit?.lat, "lat"),
        longitude: parseCoordinate(hit?.lon, "lng")
      }))
      .filter((entry) => entry.latitude !== null && entry.longitude !== null);
    if (!candidates.length) return null;

    let value = candidates[0];
    const canRankByDistance = nearLat !== null && nearLng !== null;
    if (canRankByDistance) {
      candidates.sort((a, b) => {
        const da = haversineKm(nearLat, nearLng, a.latitude, a.longitude);
        const db = haversineKm(nearLat, nearLng, b.latitude, b.longitude);
        return (da ?? Number.POSITIVE_INFINITY) - (db ?? Number.POSITIVE_INFINITY);
      });
      value = candidates[0];
    }

    geocodeCache.set(address, { value, expiresAt: Date.now() + NOMINATIM_CACHE_TTL_MS });
    return value;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
};

const withIndiaCode = (rawNumber) => {
  const digits = normalizeNumber(rawNumber || DEFAULT_ADMIN_WHATSAPP);
  if (!digits) return `91${DEFAULT_ADMIN_WHATSAPP}`;
  if (digits.startsWith("91") && digits.length >= 12) return digits;
  if (digits.length === 10) return `91${digits}`;
  return digits;
};

const buildWhatsAppMessage = (order, customerName = "Customer") => {
  const deliveryLine = order.deliveryType === "scheduled"
    ? `Scheduled for: ${order.scheduledFor || order.deliveryDate || "N/A"}`
    : "Delivery: Instant (ASAP)";

  const lines = [
    "New GrowCityClub order received",
    `Order ID: ${order._id}`,
    `Customer: ${customerName}`,
    `Store: ${order.store?.storeName || "Assigned Store"}`,
    `Total: Rs ${order.total}`,
    `Payment: ${order.paymentMethod.toUpperCase()} (${order.paymentStatus})`,
    `Pincode: ${order.pincode}`,
    `Address: ${order.address}`,
    deliveryLine
  ];

  return encodeURIComponent(lines.join("\n"));
};

const buildWhatsAppUrl = (order, customerName) => {
  const number = withIndiaCode(process.env.ADMIN_WHATSAPP_NUMBER || DEFAULT_ADMIN_WHATSAPP);
  const text = buildWhatsAppMessage(order, customerName);
  return `https://wa.me/${number}?text=${text}`;
};

const ensureServiceable = async (pincode) => {
  if (!pincode) throw new ApiError(400, "Pincode required");
  const serviceable = await ServiceLocation.findOne({ pincode, isActive: true });
  if (!serviceable) throw new ApiError(400, "Location not serviceable");
  return serviceable;
};

const validateDelivery = ({ deliveryType = "instant", scheduledFor }) => {
  if (!["instant", "scheduled"].includes(deliveryType)) {
    throw new ApiError(400, "Invalid delivery type");
  }

  if (deliveryType === "scheduled") {
    if (!scheduledFor) throw new ApiError(400, "Please choose schedule date and time");
    const scheduledTime = new Date(scheduledFor);
    if (Number.isNaN(scheduledTime.getTime())) throw new ApiError(400, "Invalid schedule date/time");
    if (scheduledTime.getTime() < Date.now()) throw new ApiError(400, "Scheduled date/time must be in the future");
  }
};

const createOrderRecord = async ({
  req,
  lineItems,
  total,
  payload,
  storeId,
  paymentMethod,
  paymentStatus,
  razorpayOrderId = "",
  razorpayPaymentId = "",
  deliveryOtp = generateDeliveryOtp()
}) =>
  Order.create({
    user: req.user._id,
    store: storeId,
    items: lineItems,
    total,
    address: payload.address,
    pincode: payload.pincode,
    deliveryLatitude: payload.deliveryLatitude,
    deliveryLongitude: payload.deliveryLongitude,
    deliveryType: payload.deliveryType,
    scheduledFor: payload.scheduledFor,
    deliveryDate: payload.deliveryDate,
    deliverySlot: payload.deliverySlot,
    paymentMethod,
    paymentStatus,
    deliveryOtp,
    razorpayOrderId,
    razorpayPaymentId
  });

const createRazorpayOrderRequest = async ({ amount, receipt, notes }) => {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    throw new ApiError(500, "Razorpay keys missing in server env");
  }

  const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
  const response = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Basic ${auth}`
    },
    body: JSON.stringify({
      amount,
      currency: "INR",
      receipt,
      notes
    })
  });

  const data = await response.json();
  if (!response.ok) {
    throw new ApiError(400, data?.error?.description || data?.message || "Failed to create Razorpay order");
  }

  return { keyId, order: data };
};

const getRazorpayAuthHeader = () => {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    throw new ApiError(500, "Razorpay keys missing in server env");
  }

  return {
    keyId,
    authHeader: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`
  };
};

const createRazorpayPaymentLinkRequest = async ({ order }) => {
  const { authHeader } = getRazorpayAuthHeader();
  const amount = Math.round(Number(order.total || 0) * 100);
  if (!amount || amount <= 0) {
    throw new ApiError(400, "Invalid order total for payment link");
  }

  const response = await fetch("https://api.razorpay.com/v1/payment_links", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: authHeader
    },
    body: JSON.stringify({
      amount,
      currency: "INR",
      accept_partial: false,
      description: `COD collection for order #${String(order._id).slice(-6)}`,
      reference_id: `gcc_order_${String(order._id)}`,
      notes: {
        orderId: String(order._id),
        storeId: String(order.store?._id || order.store || ""),
        riderId: String(order.assignedRider?._id || order.assignedRider || "")
      },
      notify: {
        sms: false,
        email: false
      },
      reminder_enable: false
    })
  });

  const data = await response.json();
  if (!response.ok) {
    throw new ApiError(400, data?.error?.description || data?.message || "Failed to generate Razorpay payment link");
  }
  return data;
};

const buildQrImageFromLink = (url = "") => {
  if (!url) return "";
  return `https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=${encodeURIComponent(url)}`;
};

const verifyRazorpayWebhookSignature = (rawBody, signature) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET || "";
  if (!secret) throw new ApiError(500, "RAZORPAY_WEBHOOK_SECRET missing in env");
  if (!signature) return false;

  const digest = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  return digest === signature;
};

const resolveOrderStore = async ({ storeId = "", pincode = "" }) => {
  const store = await resolveStoreForRequest({ storeId, pincode });
  if (!store) {
    throw new ApiError(404, "No active store found for selected location");
  }
  return store;
};

const buildOrderPayload = ({
  address,
  pincode,
  latitude = null,
  longitude = null,
  deliveryType = "instant",
  scheduledFor = "",
  deliveryDate = "",
  deliverySlot = ""
}) => ({
  address: address.trim(),
  pincode,
  deliveryLatitude: Number.isFinite(Number(latitude)) ? Number(latitude) : null,
  deliveryLongitude: Number.isFinite(Number(longitude)) ? Number(longitude) : null,
  deliveryType,
  scheduledFor: deliveryType === "scheduled" ? scheduledFor : "",
  deliveryDate: deliveryType === "scheduled" ? scheduledFor : deliveryDate,
  deliverySlot: deliveryType === "scheduled" ? "Scheduled" : deliverySlot || "ASAP"
});

const ensureStoreSupportsPaymentMethod = (store, paymentMethod) => {
  const configuredMode = store.paymentMode || "both";
  if (configuredMode !== "both" && configuredMode !== paymentMethod) {
    const label = paymentMethod === "cod" ? "Cash on Delivery" : "Online payment";
    throw new ApiError(400, `${label} is not available for this store`);
  }
};

const calculateDeliveryFee = (itemTotal = 0) =>
  Number(itemTotal) >= FREE_DELIVERY_THRESHOLD ? 0 : STANDARD_DELIVERY_FEE;

export const createOrder = asyncHandler(async (req, res) => {
  const {
    items,
    address,
    pincode,
    storeId = "",
    latitude = null,
    longitude = null,
    deliveryType = "instant",
    scheduledFor = "",
    deliveryDate = "",
    deliverySlot = "",
    paymentMethod = "cod"
  } = req.body;

  if (paymentMethod !== "cod") {
    throw new ApiError(400, "Use online payment endpoint for prepaid orders");
  }
  if (!address?.trim()) throw new ApiError(400, "Delivery address required");

  await ensureServiceable(pincode);
  validateDelivery({ deliveryType, scheduledFor });

  const store = await resolveOrderStore({ storeId, pincode });
  ensureStoreSupportsPaymentMethod(store, "cod");
  const { lineItems, stockOps, total: itemTotal } = await prepareOrderInventoryItems({ items, storeId: store._id });
  const deliveryFee = calculateDeliveryFee(itemTotal);
  const total = Number(itemTotal) + Number(deliveryFee);
  await applyInventoryStockUpdates(stockOps);

  const payload = buildOrderPayload({
    address,
    pincode,
    latitude,
    longitude,
    deliveryType,
    scheduledFor,
    deliveryDate,
    deliverySlot
  });
  const order = await createOrderRecord({
    req,
    lineItems,
    total,
    payload,
    storeId: store._id,
    paymentMethod: "cod",
    paymentStatus: "pending"
  });

  const populatedOrder = await Order.findById(order._id).populate("store", "storeName city state pincode");
  res.status(201).json({
    order: populatedOrder,
    billing: {
      itemTotal,
      deliveryFee,
      total
    },
    adminWhatsAppUrl: buildWhatsAppUrl(populatedOrder, req.user?.name)
  });
});

export const createRazorpayOrder = asyncHandler(async (req, res) => {
  const {
    items,
    address,
    pincode,
    storeId = "",
    latitude = null,
    longitude = null,
    deliveryType = "instant",
    scheduledFor = "",
    deliveryDate = "",
    deliverySlot = ""
  } = req.body;

  if (!address?.trim()) throw new ApiError(400, "Delivery address required");

  await ensureServiceable(pincode);
  validateDelivery({ deliveryType, scheduledFor });

  const store = await resolveOrderStore({ storeId, pincode });
  ensureStoreSupportsPaymentMethod(store, "online");
  const { total: itemTotal } = await prepareOrderInventoryItems({ items, storeId: store._id });
  const deliveryFee = calculateDeliveryFee(itemTotal);
  const total = Number(itemTotal) + Number(deliveryFee);
  const amount = Math.round(total * 100);
  const receipt = `gcc_${Date.now()}_${String(req.user._id).slice(-6)}`;

  const { keyId, order } = await createRazorpayOrderRequest({
    amount,
    receipt,
    notes: {
      customerId: String(req.user._id),
      storeId: String(store._id),
      pincode,
      latitude: Number.isFinite(Number(latitude)) ? Number(latitude) : null,
      longitude: Number.isFinite(Number(longitude)) ? Number(longitude) : null,
      deliveryType,
      scheduledFor: deliveryType === "scheduled" ? scheduledFor : "",
      deliveryDate: deliveryType === "scheduled" ? scheduledFor : deliveryDate,
      deliverySlot: deliveryType === "scheduled" ? "Scheduled" : deliverySlot || "ASAP"
    }
  });

  res.json({ keyId, razorpayOrder: order, amountInRupees: total, store });
});

export const verifyPaymentAndCreateOrder = asyncHandler(async (req, res) => {
  const {
    items,
    address,
    pincode,
    storeId = "",
    latitude = null,
    longitude = null,
    deliveryType = "instant",
    scheduledFor = "",
    deliveryDate = "",
    deliverySlot = "",
    razorpay_order_id: razorpayOrderId,
    razorpay_payment_id: razorpayPaymentId,
    razorpay_signature: razorpaySignature
  } = req.body;

  if (!address?.trim()) throw new ApiError(400, "Delivery address required");
  if (!razorpayOrderId || !razorpayPaymentId || !razorpaySignature) {
    throw new ApiError(400, "Missing payment details");
  }

  const generated = crypto
    .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET || "")
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest("hex");

  if (generated !== razorpaySignature) {
    throw new ApiError(400, "Payment verification failed");
  }

  await ensureServiceable(pincode);
  validateDelivery({ deliveryType, scheduledFor });

  const store = await resolveOrderStore({ storeId, pincode });
  const { lineItems, stockOps, total: itemTotal } = await prepareOrderInventoryItems({ items, storeId: store._id });
  const deliveryFee = calculateDeliveryFee(itemTotal);
  const total = Number(itemTotal) + Number(deliveryFee);
  await applyInventoryStockUpdates(stockOps);

  const payload = buildOrderPayload({
    address,
    pincode,
    latitude,
    longitude,
    deliveryType,
    scheduledFor,
    deliveryDate,
    deliverySlot
  });
  const order = await createOrderRecord({
    req,
    lineItems,
    total,
    payload,
    storeId: store._id,
    paymentMethod: "online",
    paymentStatus: "paid",
    razorpayOrderId,
    razorpayPaymentId
  });

  const populatedOrder = await Order.findById(order._id).populate("store", "storeName city state pincode");
  res.status(201).json({
    order: populatedOrder,
    billing: {
      itemTotal,
      deliveryFee,
      total
    },
    adminWhatsAppUrl: buildWhatsAppUrl(populatedOrder, req.user?.name)
  });
});

export const myOrders = asyncHandler(async (req, res) => {
  const orders = await Order.find({ user: req.user._id })
    .populate("store", "storeName city pincode latitude longitude deliveryRadius")
    .populate("assignedRider", "name phone username")
    .sort({ createdAt: -1 });

  const orderIds = orders.map((order) => order._id);
  const ratings = await OrderItemRating.find({
    user: req.user._id,
    order: { $in: orderIds }
  }).lean();

  const ratingsByOrder = ratings.reduce((acc, rating) => {
    const key = String(rating.order);
    if (!acc[key]) acc[key] = [];
    acc[key].push({
      itemKey: rating.itemKey,
      product: rating.product,
      inventory: rating.inventory,
      rating: rating.rating,
      comment: rating.comment || ""
    });
    return acc;
  }, {});

  res.json(
    orders.map((order) => ({
      ...order.toObject(),
      myRatings: ratingsByOrder[String(order._id)] || []
    }))
  );
});

export const allOrders = asyncHandler(async (req, res) => {
  const role = req.user?.role;
  const now = new Date();
  const expiredAssignments = {
    assignmentStatus: "pending",
    assignmentResponseDeadline: { $lte: now }
  };

  if (role === "store_manager") {
    expiredAssignments.store = req.storeManager?.storeId?._id || req.user.storeId;
  }
  if (role === "rider") {
    expiredAssignments.assignedRider = req.rider?._id || req.user._id;
  }

  await Order.updateMany(expiredAssignments, {
    $set: {
      assignmentStatus: "expired",
      assignmentResponseAt: now,
      assignmentResponseDeadline: null
    }
  });

  const query = {};
  if (role === "store_manager") {
    query.store = req.storeManager?.storeId?._id || req.user.storeId;
  }
  if (role === "rider") {
    query.assignedRider = req.rider?._id || req.user._id;
    query.$or = [
      { assignmentStatus: { $in: ["pending", "accepted"] } },
      { assignmentStatus: { $exists: false }, status: { $in: ["out_for_delivery", "shipped"] } }
    ];
  }

  const orders = await Order.find(query)
    .populate("user", "name email")
    .populate("store", "storeName city pincode")
    .populate("assignedRider", "name phone username isOnline lastSeenAt")
    .sort({ createdAt: -1 });

  const withWhatsApp = orders.map((order) => ({
    ...serializeOrderForRole(order, role),
    adminWhatsAppUrl: buildWhatsAppUrl(order, order.user?.name || "Customer")
  }));

  res.json(withWhatsApp);
});
export const updateOrderStatus = asyncHandler(async (req, res) => {
  const existing = await Order.findById(req.params.id).select("store assignedRider status");
  if (!existing) throw new ApiError(404, "Order not found");

  const nextStatus = String(req.body?.status || "").trim().toLowerCase();
  if (!nextStatus) throw new ApiError(400, "Status is required");

  if (req.user?.role === "store_manager") {
    const managerStoreId = String(req.storeManager?.storeId?._id || req.user.storeId || "");
    if (String(existing.store) !== managerStoreId) {
      throw new ApiError(403, "You can manage orders for your store only");
    }
  }
  if (req.user?.role === "rider") {
    throw new ApiError(403, "Manual status update disabled. Use OTP delivery confirmation.");
  }

  if (nextStatus !== "cancelled") {
    throw new ApiError(400, "Manual status update disabled. Status changes are automatic.");
  }
  if (["delivered", "cancelled"].includes(String(existing.status || "").toLowerCase())) {
    throw new ApiError(400, "Finalized order cannot be cancelled");
  }

  const order = await Order.findByIdAndUpdate(req.params.id, { status: "cancelled" }, { new: true })
    .populate("assignedRider", "name phone username");
  res.json(order);
});

export const updateOrderPaymentStatus = asyncHandler(async (req, res) => {
  throw new ApiError(400, "Manual payment status update disabled. Payment is updated on delivery confirmation.");
});

export const assignOrderRider = asyncHandler(async (req, res) => {
  const riderId = String(req.body?.riderId || "").trim();
  if (!riderId) throw new ApiError(400, "riderId is required");

  const order = await Order.findById(req.params.id).select(
    "store assignedRider status deliveryOtp assignmentStatus assignmentResponseDeadline assignmentAttempt"
  );
  if (!order) throw new ApiError(404, "Order not found");
  if (["delivered", "cancelled"].includes(String(order.status || "").toLowerCase())) {
    throw new ApiError(400, "Cannot assign rider for finalized order");
  }

  if (req.user?.role === "store_manager") {
    const managerStoreId = String(req.storeManager?.storeId?._id || req.user.storeId || "");
    if (String(order.store) !== managerStoreId) {
      throw new ApiError(403, "You can assign riders for your store only");
    }
  }

  const currentAssignmentPending = order.assignmentStatus === "pending"
    && order.assignmentResponseDeadline
    && new Date(order.assignmentResponseDeadline).getTime() > Date.now();
  if (currentAssignmentPending) {
    throw new ApiError(409, "Wait for the rider to accept, reject, or time out before reassigning");
  }
  if (order.assignmentStatus === "accepted" || ["out_for_delivery", "shipped"].includes(String(order.status || "").toLowerCase())) {
    throw new ApiError(409, "This order is already accepted by a rider");
  }

  const onlineSince = new Date(Date.now() - 45000);
  const rider = await Rider.findOne({
    _id: riderId,
    storeId: order.store,
    isActive: true,
    isOnline: true,
    lastSeenAt: { $gte: onlineSince }
  }).select("storeId isActive isOnline lastSeenAt name phone username");
  if (!rider) throw new ApiError(409, "Rider is offline or not available");

  order.assignedRider = rider._id;
  order.assignedAt = new Date();
  order.assignmentStatus = "pending";
  order.assignmentResponseDeadline = new Date(Date.now() + 15000);
  order.assignmentResponseAt = null;
  order.assignmentAttempt = Number(order.assignmentAttempt || 0) + 1;
  order.deliveryOtp = order.deliveryOtp || generateDeliveryOtp();
  await order.save();

  const updated = await Order.findById(order._id)
    .populate("assignedRider", "name phone username isOnline lastSeenAt")
    .populate("store", "storeName city pincode");

  res.json({
    message: "Assignment request sent. Rider has 15 seconds to respond.",
    order: updated
  });
});

export const respondToOrderAssignment = asyncHandler(async (req, res) => {
  const response = String(req.body?.response || "").trim().toLowerCase();
  if (!["accepted", "rejected"].includes(response)) {
    throw new ApiError(400, "Response must be accepted or rejected");
  }

  const riderId = req.rider?._id || req.user?._id;
  const now = new Date();
  const update = {
    assignmentStatus: response,
    assignmentResponseAt: now,
    assignmentResponseDeadline: null
  };
  if (response === "accepted") update.status = "out_for_delivery";

  const order = await Order.findOneAndUpdate(
    {
      _id: req.params.id,
      assignedRider: riderId,
      assignmentStatus: "pending",
      assignmentResponseDeadline: { $gt: now }
    },
    { $set: update },
    { new: true }
  )
    .populate("assignedRider", "name phone username")
    .populate("store", "storeName city pincode");

  if (order) {
    return res.json({
      message: response === "accepted" ? "Order accepted" : "Order rejected. Store manager will be notified.",
      order: serializeOrderForRole(order, "rider")
    });
  }

  const expired = await Order.findOneAndUpdate(
    {
      _id: req.params.id,
      assignedRider: riderId,
      assignmentStatus: "pending",
      assignmentResponseDeadline: { $lte: now }
    },
    {
      $set: {
        assignmentStatus: "expired",
        assignmentResponseAt: now,
        assignmentResponseDeadline: null
      }
    },
    { new: true }
  );
  if (expired) throw new ApiError(409, "The 15-second response window expired");

  const existing = await Order.findById(req.params.id).select("assignedRider assignmentStatus");
  if (!existing || String(existing.assignedRider || "") !== String(riderId)) {
    throw new ApiError(403, "This assignment is no longer assigned to you");
  }
  throw new ApiError(409, "This assignment is no longer pending");
});
export const confirmOrderDeliveryWithOtp = asyncHandler(async (req, res) => {
  if (req.user?.role !== "rider") {
    throw new ApiError(403, "Rider access required");
  }

  const providedOtp = String(req.body?.otp || "").trim();
  const collectionMode = normalizeCollectionMode(req.body?.collectionMode);
  if (!/^\d{4}$/.test(providedOtp)) {
    throw new ApiError(400, "Valid 4-digit OTP is required");
  }

  const order = await Order.findById(req.params.id)
    .populate("assignedRider", "name phone username")
    .populate("store", "storeName city pincode")
    .populate("user", "name email");
  if (!order) throw new ApiError(404, "Order not found");

  const riderId = String(req.rider?._id || req.user._id || "");
  if (String(order.assignedRider?._id || order.assignedRider || "") !== riderId) {
    throw new ApiError(403, "Order is not assigned to this rider");
  }
  if (order.assignmentStatus === "pending") {
    throw new ApiError(409, "Accept the assignment before confirming delivery");
  }
  if (order.assignmentStatus !== "accepted" && !["out_for_delivery", "shipped"].includes(String(order.status || "").toLowerCase())) {
    throw new ApiError(409, "This order is not ready for delivery");
  }
  if (String(order.status || "").toLowerCase() === "cancelled") {
    throw new ApiError(400, "Cancelled order cannot be delivered");
  }
  if (String(order.status || "").toLowerCase() === "delivered") {
    return res.json({ message: "Order already delivered", order: serializeOrderForRole(order, req.user?.role) });
  }
  if (!order.deliveryOtp || String(order.deliveryOtp) !== providedOtp) {
    throw new ApiError(400, "Invalid OTP");
  }

  if (order.paymentMethod === "cod") {
    if (order.paymentStatus === "paid") {
      order.deliveryCollectedBy = order.deliveryCollectedBy || "online";
    } else if (collectionMode === "cash") {
      order.deliveryCollectedBy = "cash";
      order.paymentStatus = "paid";
      order.codPaymentCollectedAt = new Date();
    } else if (collectionMode === "online") {
      throw new ApiError(400, "Online COD payment pending. Generate QR and collect payment first.");
    } else {
      throw new ApiError(400, "Please choose payment mode: cash or online");
    }
  } else {
    order.deliveryCollectedBy = "online";
    if (order.paymentStatus !== "paid") {
      order.paymentStatus = "paid";
    }
  }

  order.status = "delivered";
  order.deliveredAt = new Date();
  order.deliveryOtpVerifiedAt = new Date();
  await order.save();

  res.json({
    message: "Delivery confirmed successfully",
    order: serializeOrderForRole(order, req.user?.role)
  });
});

export const riderCollectionSummary = asyncHandler(async (req, res) => {
  const match = {};
  if (req.user?.role === "store_manager") {
    match.store = new mongoose.Types.ObjectId(String(req.storeManager?.storeId?._id || req.user.storeId || ""));
  }
  if (req.user?.role === "rider") {
    match.assignedRider = new mongoose.Types.ObjectId(String(req.rider?._id || req.user._id || ""));
  }
  if (req.query.storeId && req.query.storeId !== "all" && req.user?.role === "admin") {
    if (!mongoose.Types.ObjectId.isValid(req.query.storeId)) throw new ApiError(400, "Invalid storeId");
    match.store = new mongoose.Types.ObjectId(req.query.storeId);
  }

  const rows = await Order.aggregate([
    { $match: match },
    {
      $group: {
        _id: "$assignedRider",
        totalAssignedOrders: { $sum: { $cond: [{ $ifNull: ["$assignedRider", false] }, 1, 0] } },
        totalDeliveredOrders: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
        totalDeliveredAmount: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, "$total", 0] } },
        codCollectedAmount: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ["$status", "delivered"] },
                  { $eq: ["$paymentMethod", "cod"] },
                  { $eq: ["$paymentStatus", "paid"] }
                ]
              },
              "$total",
              0
            ]
          }
        },
        onlinePaidAmount: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ["$status", "delivered"] },
                  { $eq: ["$paymentMethod", "online"] }
                ]
              },
              "$total",
              0
            ]
          }
        }
      }
    },
    { $match: { _id: { $ne: null } } },
    {
      $lookup: {
        from: "riders",
        localField: "_id",
        foreignField: "_id",
        as: "rider"
      }
    },
    { $unwind: { path: "$rider", preserveNullAndEmptyArrays: true } },
    {
      $project: {
        _id: 0,
        rider: {
          _id: "$rider._id",
          name: "$rider.name",
          phone: "$rider.phone",
          username: "$rider.username"
        },
        totalAssignedOrders: 1,
        totalDeliveredOrders: 1,
        totalDeliveredAmount: { $round: ["$totalDeliveredAmount", 2] },
        codCollectedAmount: { $round: ["$codCollectedAmount", 2] },
        onlinePaidAmount: { $round: ["$onlinePaidAmount", 2] }
      }
    },
    { $sort: { totalDeliveredAmount: -1 } }
  ]);

  res.json({
    summary: rows
  });
});

export const createCodPaymentLink = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id)
    .populate("store", "storeName city pincode")
    .populate("assignedRider", "name phone username")
    .populate("user", "name email phone");

  if (!order) throw new ApiError(404, "Order not found");
  if (order.paymentMethod !== "cod") {
    throw new ApiError(400, "Payment link can be generated only for COD orders");
  }
  if (order.paymentStatus === "paid") {
    throw new ApiError(400, "Order already marked as paid");
  }

  if (req.user?.role === "store_manager") {
    const managerStoreId = String(req.storeManager?.storeId?._id || req.user.storeId || "");
    if (String(order.store?._id || order.store) !== managerStoreId) {
      throw new ApiError(403, "You can manage orders for your store only");
    }
  }
  if (req.user?.role === "rider") {
    if (String(order.assignedRider?._id || order.assignedRider || "") !== String(req.rider?._id || req.user._id)) {
      throw new ApiError(403, "Only assigned rider can generate COD payment link");
    }
    if (order.assignmentStatus === "pending") {
      throw new ApiError(409, "Accept the delivery assignment before collecting payment");
    }
  }
  if (order.codPaymentLinkId && order.codPaymentLinkUrl) {
    return res.json({
      message: "COD payment link already exists",
      paymentLink: {
        id: order.codPaymentLinkId,
        url: order.codPaymentLinkUrl,
        qrImageUrl: order.codPaymentQrImageUrl
      },
      order: serializeOrderForRole(order, req.user?.role)
    });
  }

  const paymentLink = await createRazorpayPaymentLinkRequest({ order });
  const shortUrl = paymentLink?.short_url || "";
  const qrImageUrl = buildQrImageFromLink(shortUrl);

  order.codPaymentLinkId = paymentLink.id || "";
  order.codPaymentLinkUrl = shortUrl;
  order.codPaymentQrImageUrl = qrImageUrl;
  await order.save();

  res.json({
    message: "COD payment link generated",
    paymentLink: {
      id: order.codPaymentLinkId,
      url: order.codPaymentLinkUrl,
      qrImageUrl: order.codPaymentQrImageUrl
    },
    order: serializeOrderForRole(order, req.user?.role)
  });
});

export const razorpayPaymentLinkWebhook = asyncHandler(async (req, res) => {
  const signature = req.headers["x-razorpay-signature"];
  const rawBody = req.body;
  const isValid = verifyRazorpayWebhookSignature(rawBody, signature);

  if (!isValid) {
    return res.status(401).json({ message: "Invalid webhook signature" });
  }

  const payload = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : "{}");
  const event = String(payload?.event || "");
  if (event !== "payment_link.paid") {
    return res.status(200).json({ ok: true, skipped: true });
  }

  const paymentLinkId = payload?.payload?.payment_link?.entity?.id || payload?.payload?.payment_link?.id || "";
  const paymentId = payload?.payload?.payment?.entity?.id || "";
  if (!paymentLinkId) {
    return res.status(200).json({ ok: true, skipped: true });
  }

  const order = await Order.findOne({ codPaymentLinkId: paymentLinkId });
  if (!order) {
    return res.status(200).json({ ok: true, skipped: true });
  }

  order.paymentStatus = "paid";
  order.status = "delivered";
  order.deliveredAt = new Date();
  order.deliveryCollectedBy = "online";
  order.codPaymentCollectedAt = new Date();
  order.razorpayPaymentId = paymentId || order.razorpayPaymentId;
  await order.save();

  return res.status(200).json({ ok: true });
});

export const submitOrderRatings = asyncHandler(async (req, res) => {
  const { id: orderId } = req.params;
  const { ratings = [] } = req.body;
  if (!Array.isArray(ratings) || !ratings.length) throw new ApiError(400, "ratings array is required");

  const order = await Order.findOne({ _id: orderId, user: req.user._id });
  if (!order) throw new ApiError(404, "Order not found");

  const orderItemMap = new Map(
    (order.items || []).map((item) => {
      const key = String(item.inventory || item.product);
      return [key, item];
    })
  );

  const saved = [];
  for (const entry of ratings) {
    const ratingValue = Number(entry.rating);
    if (!Number.isFinite(ratingValue) || ratingValue < 1 || ratingValue > 5) {
      throw new ApiError(400, "Each rating must be between 1 and 5");
    }

    const itemKey = String(entry.inventoryId || entry.productId || "");
    const orderItem = orderItemMap.get(itemKey);
    if (!orderItem) throw new ApiError(400, "One or more rated items are not part of this order");

    const comment = String(entry.comment || "").trim().slice(0, 500);
    const doc = await OrderItemRating.findOneAndUpdate(
      { user: req.user._id, order: order._id, itemKey },
      {
        $set: {
          product: orderItem.product,
          inventory: orderItem.inventory,
          itemKey,
          rating: Math.round(ratingValue),
          comment
        }
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    saved.push(doc);
  }

  res.status(201).json({
    message: "Ratings submitted",
    ratings: saved
  });
});

export const getOrderTrackingMeta = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id)
    .select("user store status createdAt deliveryLatitude deliveryLongitude assignedRider address pincode")
    .populate("store", "storeName city pincode latitude longitude deliveryRadius");

  if (!order) throw new ApiError(404, "Order not found");

  const role = req.user?.role;
  if (role === "store_manager") {
    const managerStoreId = String(req.storeManager?.storeId?._id || req.user.storeId || "");
    if (String(order.store?._id || order.store) !== managerStoreId) {
      throw new ApiError(403, "You can access tracking for your store orders only");
    }
  } else if (role === "rider") {
    const riderId = String(req.rider?._id || req.user._id || "");
    if (String(order.assignedRider || "") !== riderId) {
      throw new ApiError(403, "Order is not assigned to this rider");
    }
  } else if (role !== "admin" && String(order.user) !== String(req.user?._id || "")) {
    throw new ApiError(403, "Access denied");
  }

  const originLat = parseCoordinate(order?.store?.latitude, "lat");
  const originLng = parseCoordinate(order?.store?.longitude, "lng");
  let destLat = parseCoordinate(order?.deliveryLatitude, "lat");
  let destLng = parseCoordinate(order?.deliveryLongitude, "lng");

  const currentDirectDistance = haversineKm(originLat, originLng, destLat, destLng);
  const suspiciousStoredCoords = Number.isFinite(currentDirectDistance) && currentDirectDistance > 300;

  if (destLat === null || destLng === null || suspiciousStoredCoords) {
    const geocodeInput = normalizeAddressForGeocode(
      `${order.address || ""}, ${order.pincode || ""}, India`
    );
    const geocoded = await geocodeAddressWithNominatim(geocodeInput, {
      nearLat: originLat,
      nearLng: originLng
    });
    if (geocoded) {
      const sanityDistance = haversineKm(originLat, originLng, geocoded.latitude, geocoded.longitude);
      if (!Number.isFinite(sanityDistance) || sanityDistance <= 300) {
        destLat = geocoded.latitude;
        destLng = geocoded.longitude;
        order.deliveryLatitude = destLat;
        order.deliveryLongitude = destLng;
        await order.save();
      } else if (suspiciousStoredCoords) {
        destLat = null;
        destLng = null;
      }
    } else if (suspiciousStoredCoords) {
      destLat = null;
      destLng = null;
    }
  }

  const straightLineDistanceKm = haversineKm(originLat, originLng, destLat, destLng);
  const hasFullCoordinates = [originLat, originLng, destLat, destLng].every((v) => v !== null);
  let liveRoute = null;
  if (hasFullCoordinates) {
    liveRoute = await fetchTrafficAwareRoute({ originLat, originLng, destLat, destLng });
    if (!liveRoute) {
      liveRoute = await fetchOsrmRoute({ originLat, originLng, destLat, destLng });
    }
  }
  const etaMinutes = liveRoute?.etaMinutes ?? fallbackTrackingEstimate({ order, distanceKm: straightLineDistanceKm });
  const distanceKm = Number.isFinite(liveRoute?.distanceKm) ? liveRoute.distanceKm : straightLineDistanceKm;

  res.json({
    orderId: order._id,
    status: order.status,
    source: liveRoute?.source || "fallback",
    distanceKm: Number.isFinite(distanceKm) ? Number(distanceKm.toFixed(2)) : null,
    etaMinutes,
    durationInTrafficMinutes: liveRoute?.durationInTrafficMinutes ?? null,
    durationStaticMinutes: liveRoute?.durationStaticMinutes ?? null,
    mapUrl: buildRouteMapUrl({ originLat, originLng, destLat, destLng }),
    updatedAt: new Date().toISOString()
  });
});

const aggregateStoreSales = async ({ match = {}, dateFormat = "%Y-%m-%d" } = {}) =>
  Order.aggregate([
    { $match: match },
    {
      $addFields: {
        itemsCount: { $sum: "$items.qty" },
        periodKey: { $dateToString: { format: dateFormat, date: "$createdAt" } }
      }
    },
    {
      $group: {
        _id: { store: "$store", period: "$periodKey" },
        orders: { $sum: 1 },
        revenue: { $sum: "$total" },
        itemsSold: { $sum: "$itemsCount" }
      }
    },
    {
      $lookup: {
        from: "stores",
        localField: "_id.store",
        foreignField: "_id",
        as: "store"
      }
    },
    { $unwind: { path: "$store", preserveNullAndEmptyArrays: true } },
    {
      $project: {
        _id: 0,
        period: "$_id.period",
        store: {
          _id: "$store._id",
          storeName: "$store.storeName",
          city: "$store.city",
          pincode: "$store.pincode"
        },
        orders: 1,
        revenue: { $round: ["$revenue", 2] },
        itemsSold: 1
      }
    },
    { $sort: { period: -1, revenue: -1 } }
  ]);

export const storeSalesAnalytics = asyncHandler(async (req, res) => {
  const requestedStoreId = req.query.storeId || "all";
  const storeId = req.user?.role === "store_manager"
    ? String(req.storeManager?.storeId?._id || req.user.storeId || "")
    : requestedStoreId;
  const match = { status: { $ne: "cancelled" } };
  if (storeId && storeId !== "all") {
    if (!mongoose.Types.ObjectId.isValid(storeId)) throw new ApiError(400, "Invalid storeId");
    match.store = new mongoose.Types.ObjectId(storeId);
  }

  const [daily, monthly, yearly, totals] = await Promise.all([
    aggregateStoreSales({ match, dateFormat: "%Y-%m-%d" }),
    aggregateStoreSales({ match, dateFormat: "%Y-%m" }),
    aggregateStoreSales({ match, dateFormat: "%Y" }),
    Order.aggregate([
      { $match: match },
      {
        $addFields: {
          itemsCount: { $sum: "$items.qty" }
        }
      },
      {
        $group: {
          _id: "$store",
          orders: { $sum: 1 },
          revenue: { $sum: "$total" },
          itemsSold: { $sum: "$itemsCount" }
        }
      },
      {
        $lookup: {
          from: "stores",
          localField: "_id",
          foreignField: "_id",
          as: "store"
        }
      },
      { $unwind: { path: "$store", preserveNullAndEmptyArrays: true } },
      {
        $project: {
          _id: 0,
          store: {
            _id: "$store._id",
            storeName: "$store.storeName",
            city: "$store.city",
            pincode: "$store.pincode"
          },
          orders: 1,
          revenue: { $round: ["$revenue", 2] },
          itemsSold: 1
        }
      },
      { $sort: { revenue: -1 } }
    ])
  ]);

  res.json({
    summary: totals,
    daily,
    monthly,
    yearly
  });
});
