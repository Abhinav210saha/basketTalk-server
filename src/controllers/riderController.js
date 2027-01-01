import bcrypt from "bcryptjs";
import Rider from "../models/Rider.js";
import Store from "../models/Store.js";
import asyncHandler from "../utils/asyncHandler.js";
import ApiError from "../utils/ApiError.js";

const normalizePhone = (value = "") => String(value || "").replace(/\D/g, "").slice(0, 10);
const normalizeUsername = (value = "") => String(value || "").trim().toLowerCase();

const resolveStoreScope = (req, requestedStoreId = "") => {
  if (req.user?.role === "store_manager") return String(req.user.storeId || req.storeManager?.storeId?._id || "");
  return String(requestedStoreId || "");
};

const toSafeRider = (rider) => ({
  _id: rider._id,
  name: rider.name,
  phone: rider.phone,
  username: rider.username,
  isActive: rider.isActive,
  isOnline: Boolean(rider.isOnline && rider.lastSeenAt && Date.now() - new Date(rider.lastSeenAt).getTime() <= 45000),
  lastSeenAt: rider.lastSeenAt || null,
  storeId: rider.storeId?._id || rider.storeId,
  store: rider.storeId && rider.storeId.storeName
    ? {
      _id: rider.storeId._id,
      storeName: rider.storeId.storeName,
      city: rider.storeId.city,
      pincode: rider.storeId.pincode
    }
    : null
});

export const createRider = asyncHandler(async (req, res) => {
  const storeId = resolveStoreScope(req, req.body.storeId);
  const name = String(req.body.name || "").trim();
  const phone = normalizePhone(req.body.phone);
  const username = normalizeUsername(req.body.username);
  const password = String(req.body.password || "");

  if (!storeId || !name || !phone || !username || !password) {
    throw new ApiError(400, "storeId, name, phone, username and password are required");
  }
  if (phone.length !== 10) throw new ApiError(400, "Rider phone must be 10 digits");

  const store = await Store.findOne({ _id: storeId, isActive: true });
  if (!store) throw new ApiError(404, "Active store not found");

  const exists = await Rider.findOne({ username });
  if (exists) throw new ApiError(400, "Rider username already exists");

  const hashed = await bcrypt.hash(password, 10);
  const rider = await Rider.create({
    storeId: store._id,
    name,
    phone,
    username,
    password: hashed,
    isActive: true
  });

  const populated = await Rider.findById(rider._id).populate("storeId", "storeName city pincode");
  res.status(201).json(toSafeRider(populated));
});

export const updateMyRiderStatus = asyncHandler(async (req, res) => {
  if (typeof req.body?.isOnline !== "boolean") throw new ApiError(400, "isOnline must be true or false");
  const rider = await Rider.findById(req.rider?._id);
  if (!rider || !rider.isActive) throw new ApiError(404, "Active rider not found");
  rider.isOnline = req.body.isOnline;
  rider.lastSeenAt = rider.isOnline ? new Date() : null;
  await rider.save();
  const populated = await Rider.findById(rider._id).populate("storeId", "storeName city pincode");
  res.json(toSafeRider(populated));
});

export const riderHeartbeat = asyncHandler(async (req, res) => {
  const rider = await Rider.findById(req.rider?._id);
  if (!rider || !rider.isActive) throw new ApiError(404, "Active rider not found");
  if (rider.isOnline) {
    rider.lastSeenAt = new Date();
    await rider.save();
  }
  res.json({ isOnline: Boolean(rider.isOnline) });
});

export const getRiders = asyncHandler(async (req, res) => {
  const storeId = resolveStoreScope(req, req.query.storeId || "");
  const query = {};
  if (storeId) query.storeId = storeId;

  const riders = await Rider.find(query)
    .populate("storeId", "storeName city pincode")
    .sort({ createdAt: -1 });

  res.json(riders.map(toSafeRider));
});

export const updateRider = asyncHandler(async (req, res) => {
  const rider = await Rider.findById(req.params.id).populate("storeId", "storeName city pincode isActive");
  if (!rider) throw new ApiError(404, "Rider not found");

  if (req.user?.role === "store_manager") {
    const scopedStoreId = String(req.user.storeId || req.storeManager?.storeId?._id || "");
    if (String(rider.storeId?._id || rider.storeId) !== scopedStoreId) {
      throw new ApiError(403, "You can manage riders for your store only");
    }
  }

  if (req.body.name !== undefined) rider.name = String(req.body.name || "").trim() || rider.name;
  if (req.body.phone !== undefined) {
    const nextPhone = normalizePhone(req.body.phone);
    if (nextPhone.length !== 10) throw new ApiError(400, "Rider phone must be 10 digits");
    rider.phone = nextPhone;
  }
  if (req.body.username !== undefined) {
    const nextUsername = normalizeUsername(req.body.username);
    if (!nextUsername) throw new ApiError(400, "Username is required");
    const exists = await Rider.findOne({ username: nextUsername });
    if (exists && String(exists._id) !== String(rider._id)) {
      throw new ApiError(400, "Rider username already exists");
    }
    rider.username = nextUsername;
  }
  if (req.body.password) {
    rider.password = await bcrypt.hash(String(req.body.password), 10);
  }
  if (req.body.isActive !== undefined) {
    rider.isActive = Boolean(req.body.isActive);
    if (!rider.isActive) {
      rider.isOnline = false;
      rider.lastSeenAt = null;
    }
  }

  await rider.save();
  const populated = await Rider.findById(rider._id).populate("storeId", "storeName city pincode");
  res.json(toSafeRider(populated));
});
