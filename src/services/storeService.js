import Store from "../models/Store.js";

const toNumber = (value) => {
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
};

export const normalizePincode = (value = "") => String(value || "").replace(/\D/g, "").slice(0, 6);

export const findNearestStore = async ({ pincode = "", latitude, longitude, city = "", state = "" } = {}) => {
  const cleanPincode = normalizePincode(pincode);
  if (cleanPincode) {
    const exactPincodeStore = await Store.findOne({
      pincode: cleanPincode,
      isActive: true
    }).sort({ createdAt: 1 });
    if (exactPincodeStore) return exactPincodeStore;
  }

  const lat = toNumber(latitude);
  const lng = toNumber(longitude);
  if (lat !== null && lng !== null) {
    const nearest = await Store.aggregate([
      {
        $geoNear: {
          near: { type: "Point", coordinates: [lng, lat] },
          distanceField: "distanceInMeters",
          spherical: true,
          query: { isActive: true }
        }
      },
      {
        $addFields: {
          distanceInKm: { $divide: ["$distanceInMeters", 1000] }
        }
      },
      {
        $match: {
          $expr: { $lte: ["$distanceInKm", "$deliveryRadius"] }
        }
      },
      { $sort: { distanceInMeters: 1 } },
      { $limit: 1 }
    ]);

    if (nearest[0]) {
      return Store.findById(nearest[0]._id);
    }
  }

  if (city) {
    const cityRegex = new RegExp(`^${String(city).trim()}$`, "i");
    const stateRegex = state ? new RegExp(`^${String(state).trim()}$`, "i") : null;
    const cityStore = await Store.findOne({
      city: cityRegex,
      ...(stateRegex ? { state: stateRegex } : {}),
      isActive: true
    }).sort({ createdAt: 1 });
    if (cityStore) return cityStore;
  }

  return null;
};
