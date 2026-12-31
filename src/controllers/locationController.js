import ServiceLocation from "../models/ServiceLocation.js";
import Store from "../models/Store.js";
import { normalizePincode } from "../services/storeService.js";

const ensureStoreLocations = async () => {
  const activeStores = await Store.find({ isActive: true }).select("storeName city pincode");
  if (!activeStores.length) return;

  for (const store of activeStores) {
    const pincode = normalizePincode(store.pincode);
    if (!pincode) continue;

    const areaName = `${store.storeName || "Store"} Area`;
    const existing = await ServiceLocation.findOne({ pincode });

    if (!existing) {
      await ServiceLocation.create({
        pincode,
        city: store.city || "Unknown City",
        areaName,
        isActive: true
      });
      continue;
    }

    let changed = false;
    if (!existing.city && store.city) {
      existing.city = store.city;
      changed = true;
    }
    if (!existing.areaName || existing.areaName === "Area") {
      existing.areaName = areaName;
      changed = true;
    }
    if (!existing.isActive) {
      existing.isActive = true;
      changed = true;
    }
    if (changed) {
      await existing.save();
    }
  }
};

export const checkPincode = async (req, res) => {
  const pincode = req.params.pincode;
  const location = await ServiceLocation.findOne({ pincode, isActive: true });
  res.json({ serviceable: !!location, location });
};

export const getLocations = async (_req, res) => {
  await ensureStoreLocations();
  const list = await ServiceLocation.find().sort({ createdAt: -1 });
  res.json(list);
};

export const addLocation = async (req, res) => {
  const location = await ServiceLocation.create(req.body);
  res.status(201).json(location);
};

export const toggleLocation = async (req, res) => {
  const location = await ServiceLocation.findById(req.params.id);
  if (!location) return res.status(404).json({ message: "Location not found" });
  location.isActive = !location.isActive;
  await location.save();
  res.json(location);
};
