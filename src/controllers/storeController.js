import bcrypt from "bcryptjs";
import Store from "../models/Store.js";
import ServiceLocation from "../models/ServiceLocation.js";
import StoreManager from "../models/StoreManager.js";
import asyncHandler from "../utils/asyncHandler.js";
import ApiError from "../utils/ApiError.js";
import { findNearestStore, normalizePincode } from "../services/storeService.js";

const toNumber = (value, fallback = null) => {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
};

const toStorePayload = (body = {}) => ({
  storeName: String(body.storeName || "").trim(),
  city: String(body.city || "").trim(),
  state: String(body.state || "").trim(),
  pincode: normalizePincode(body.pincode),
  latitude: toNumber(body.latitude, null),
  longitude: toNumber(body.longitude, null),
  deliveryRadius: Math.max(1, toNumber(body.deliveryRadius, 8)),
  paymentMode: body.paymentMode === undefined ? undefined : String(body.paymentMode || "").trim().toLowerCase(),
  isActive: body.isActive !== undefined ? Boolean(body.isActive) : true
});

const normalizeManagerUsername = (value = "") => String(value || "").trim().toLowerCase();

const syncManagerActivation = async (store) => {
  if (!store?._id) return;
  await StoreManager.updateOne(
    { storeId: store._id },
    { $set: { isActive: Boolean(store.isActive) } }
  );
};

const syncServiceableLocationForStore = async (store) => {
  if (!store?.pincode) return;
  const pincode = normalizePincode(store.pincode);
  if (pincode.length !== 6) return;

  const areaName = `${store.storeName || "Store"} Area`;
  const existing = await ServiceLocation.findOne({ pincode });
  if (!existing) {
    await ServiceLocation.create({
      pincode,
      city: store.city || "Unknown City",
      areaName,
      isActive: true
    });
    return;
  }

  existing.city = store.city || existing.city;
  existing.areaName = existing.areaName || areaName;
  existing.isActive = true;
  await existing.save();
};

export const createStore = asyncHandler(async (req, res) => {
  const payload = toStorePayload(req.body);
  const managerUsername = normalizeManagerUsername(req.body.managerUsername);
  const managerPassword = String(req.body.managerPassword || "");
  if (!payload.storeName || !payload.city || !payload.state) {
    throw new ApiError(400, "storeName, city and state are required");
  }
  if (payload.pincode.length !== 6) throw new ApiError(400, "Valid pincode is required");
  if (payload.paymentMode !== undefined && !["both", "cod", "online"].includes(payload.paymentMode)) {
    throw new ApiError(400, "paymentMode must be both, cod, or online");
  }
  if (payload.latitude === null || payload.longitude === null) {
    throw new ApiError(400, "Valid latitude and longitude are required");
  }
  if (managerUsername && !managerPassword) {
    throw new ApiError(400, "managerPassword is required when managerUsername is provided");
  }
  if (!managerUsername && managerPassword) {
    throw new ApiError(400, "managerUsername is required when managerPassword is provided");
  }
  if (managerUsername) {
    const exists = await StoreManager.findOne({ username: managerUsername });
    if (exists) throw new ApiError(400, "Manager username already in use");
  }

  const store = await Store.create(payload);
  if (managerUsername && managerPassword) {
    const hashed = await bcrypt.hash(managerPassword, 10);
    await StoreManager.create({
      storeId: store._id,
      username: managerUsername,
      password: hashed,
      isActive: store.isActive
    });
  }
  await syncServiceableLocationForStore(store);

  const createdManager = await StoreManager.findOne({ storeId: store._id }).select("username isActive");
  res.status(201).json({
    ...store.toObject(),
    manager: createdManager
      ? {
        username: createdManager.username,
        isActive: createdManager.isActive
      }
      : null
  });
});

export const updateStore = asyncHandler(async (req, res) => {
  const payload = toStorePayload(req.body);
  const store = await Store.findById(req.params.id);
  if (!store) throw new ApiError(404, "Store not found");

  if (payload.paymentMode !== undefined && !["both", "cod", "online"].includes(payload.paymentMode)) {
    throw new ApiError(400, "paymentMode must be both, cod, or online");
  }

  Object.assign(store, {
    storeName: payload.storeName || store.storeName,
    city: payload.city || store.city,
    state: payload.state || store.state,
    pincode: payload.pincode || store.pincode,
    latitude: payload.latitude !== null ? payload.latitude : store.latitude,
    longitude: payload.longitude !== null ? payload.longitude : store.longitude,
    deliveryRadius: Number.isFinite(payload.deliveryRadius) ? payload.deliveryRadius : store.deliveryRadius,
    paymentMode: payload.paymentMode === undefined ? (store.paymentMode || "both") : payload.paymentMode,
    isActive: req.body.isActive === undefined ? store.isActive : Boolean(req.body.isActive)
  });

  await store.save();
  await syncManagerActivation(store);
  await syncServiceableLocationForStore(store);
  res.json(store);
});

export const deleteStore = asyncHandler(async (req, res) => {
  const store = await Store.findById(req.params.id);
  if (!store) throw new ApiError(404, "Store not found");
  store.isActive = false;
  await store.save();
  await syncManagerActivation(store);
  res.json({ message: "Store deactivated" });
});

export const getNearbyStore = asyncHandler(async (req, res) => {
  const store = await findNearestStore({
    pincode: req.query.pincode,
    latitude: req.query.latitude,
    longitude: req.query.longitude,
    city: req.query.city,
    state: req.query.state
  });

  if (!store) {
    return res.status(404).json({ message: "No active store found for this location", store: null });
  }

  res.json({ store });
});

export const getAllStores = asyncHandler(async (req, res) => {
  const includeInactive = req.query.includeInactive === "true";
  const stores = await Store.find(includeInactive ? {} : { isActive: true }).sort({ city: 1, storeName: 1 });
  const managers = await StoreManager.find({
    storeId: { $in: stores.map((store) => store._id) }
  }).select("storeId username isActive");
  const managerByStoreId = managers.reduce((acc, entry) => {
    acc[String(entry.storeId)] = entry;
    return acc;
  }, {});

  res.json(
    stores.map((store) => {
      const manager = managerByStoreId[String(store._id)];
      return {
        ...store.toObject(),
        manager: manager
          ? {
            username: manager.username,
            isActive: manager.isActive
          }
          : null
      };
    })
  );
});

export const updateStoreManagerCredentials = asyncHandler(async (req, res) => {
  const store = await Store.findById(req.params.id);
  if (!store) throw new ApiError(404, "Store not found");

  const managerUsername = normalizeManagerUsername(req.body.managerUsername);
  const managerPassword = String(req.body.managerPassword || "");

  if (!managerUsername || !managerPassword) {
    throw new ApiError(400, "managerUsername and managerPassword are required");
  }

  const existingByUsername = await StoreManager.findOne({ username: managerUsername });
  if (existingByUsername && String(existingByUsername.storeId) !== String(store._id)) {
    throw new ApiError(400, "Manager username already in use");
  }

  const hashed = await bcrypt.hash(managerPassword, 10);
  const manager = await StoreManager.findOneAndUpdate(
    { storeId: store._id },
    {
      $set: {
        username: managerUsername,
        password: hashed,
        isActive: store.isActive
      }
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  res.json({
    message: "Store manager credentials updated",
    manager: {
      username: manager.username,
      isActive: manager.isActive
    }
  });
});
