import jwt from "jsonwebtoken";
import User from "../models/User.js";
import StoreManager from "../models/StoreManager.js";
import Rider from "../models/Rider.js";

export const protect = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.split(" ")[1] : null;
    if (!token) return res.status(401).json({ message: "Unauthorized" });

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.role === "rider") {
      const rider = await Rider.findById(decoded.id)
        .select("-password")
        .populate("storeId", "storeName city state pincode isActive");
      if (!rider || !rider.isActive || !rider.storeId?.isActive) {
        return res.status(401).json({ message: "Rider not found" });
      }

      req.rider = rider;
      req.user = {
        _id: rider._id,
        role: "rider",
        storeId: rider.storeId._id
      };
      return next();
    }

    if (decoded.role === "store_manager") {
      const manager = await StoreManager.findById(decoded.id)
        .select("-password")
        .populate("storeId", "storeName city state pincode isActive");
      if (!manager || !manager.isActive || !manager.storeId?.isActive) {
        return res.status(401).json({ message: "Store manager not found" });
      }

      req.storeManager = manager;
      req.user = {
        _id: manager._id,
        role: "store_manager",
        storeId: manager.storeId._id
      };
      return next();
    }

    const user = await User.findById(decoded.id).select("-password");
    if (!user || user.deletedAt) return res.status(401).json({ message: "User not found" });

    req.user = user;
    next();
  } catch {
    res.status(401).json({ message: "Invalid token" });
  }
};

export const adminOnly = (req, res, next) => {
  if (req.user?.role !== "admin") return res.status(403).json({ message: "Admin access required" });
  next();
};

export const storeManagerOnly = (req, res, next) => {
  if (req.user?.role !== "store_manager") {
    return res.status(403).json({ message: "Store manager access required" });
  }
  next();
};

export const adminOrStoreManager = (req, res, next) => {
  if (req.user?.role !== "admin" && req.user?.role !== "store_manager") {
    return res.status(403).json({ message: "Access denied" });
  }
  next();
};

export const riderOnly = (req, res, next) => {
  if (req.user?.role !== "rider") {
    return res.status(403).json({ message: "Rider access required" });
  }
  next();
};

export const adminStoreOrRider = (req, res, next) => {
  if (!["admin", "store_manager", "rider"].includes(req.user?.role)) {
    return res.status(403).json({ message: "Access denied" });
  }
  next();
};
