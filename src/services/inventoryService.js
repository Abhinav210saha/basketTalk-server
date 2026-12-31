import mongoose from "mongoose";
import Inventory from "../models/Inventory.js";
import Store from "../models/Store.js";
import Product from "../models/Product.js";
import ApiError from "../utils/ApiError.js";
import { findNearestStore } from "./storeService.js";

const objectId = (value) => (mongoose.Types.ObjectId.isValid(value) ? new mongoose.Types.ObjectId(value) : null);

const toMoney = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Number(num.toFixed(2)));
};

const toPositiveInt = (value, fallback = 0) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.floor(num));
};

const escapeRegex = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const buildProductFilters = ({ category = "", q = "", prefix = "" } = {}) => {
  const field = (name) => `${prefix}${name}`;
  const productMatch = { [field("isActive")]: true };
  if (category) {
    productMatch[field("category")] = { $regex: `^${escapeRegex(category)}$`, $options: "i" };
  }
  if (q) {
    const pattern = escapeRegex(q);
    productMatch.$or = [
      { [field("name")]: { $regex: pattern, $options: "i" } },
      { [field("description")]: { $regex: pattern, $options: "i" } },
      { [field("category")]: { $regex: pattern, $options: "i" } },
      { [field("brand")]: { $regex: pattern, $options: "i" } },
      { [field("searchKeywords")]: { $regex: pattern, $options: "i" } }
    ];
  }
  return productMatch;
};

const mapInventoryToProductCard = (doc) => {
  const product = doc.productId || {};
  const price = toMoney(doc.price);
  const discount = toMoney(doc.discount);
  const discountedPrice = toMoney(price - (price * discount) / 100);

  return {
    _id: String(doc._id),
    inventoryId: String(doc._id),
    storeId: String(doc.storeId?._id || doc.storeId),
    productId: String(product._id || doc.productId),
    name: product.name,
    description: product.description || "",
    image: product.image || "",
    category: product.category || "",
    brand: product.brand || "",
    unit: product.unit || product.quantityLabel || "1 unit",
    quantityLabel: product.quantityLabel || product.unit || "1 unit",
    searchKeywords: Array.isArray(product.searchKeywords) ? product.searchKeywords : [],
    price: discountedPrice,
    mrp: price,
    discount,
    stock: toPositiveInt(doc.stock),
    isAvailable: Boolean(doc.isAvailable && doc.stock > 0)
  };
};

export const resolveStoreForRequest = async ({ storeId = "", pincode = "", latitude, longitude, city = "", state = "" } = {}) => {
  if (storeId) {
    const selected = await Store.findOne({ _id: storeId, isActive: true });
    if (selected) return selected;
  }

  const nearest = await findNearestStore({ pincode, latitude, longitude, city, state });
  return nearest;
};

export const getStoreInventoryProducts = async ({
  storeId,
  category = "",
  q = "",
  includeUnavailable = false
} = {}) => {
  if (!storeId) throw new ApiError(400, "storeId is required");
  const storeObjectId = objectId(storeId);
  if (!storeObjectId) throw new ApiError(400, "Invalid storeId");

  const inventoryMatch = { storeId: storeObjectId };
  if (!includeUnavailable) {
    inventoryMatch.isAvailable = true;
    inventoryMatch.stock = { $gt: 0 };
  }

  const products = await Inventory.aggregate([
    { $match: inventoryMatch },
    {
      $lookup: {
        from: "products",
        localField: "productId",
        foreignField: "_id",
        as: "product"
      }
    },
    { $unwind: "$product" },
    { $match: buildProductFilters({ category, q, prefix: "product." }) },
    { $sort: { "product.createdAt": -1 } }
  ]);

  return products.map((entry) => mapInventoryToProductCard({
    ...entry,
    productId: entry.product
  }));
};

export const getProductsByLocation = async ({
  storeId = "",
  pincode = "",
  latitude,
  longitude,
  city = "",
  state = "",
  category = "",
  q = "",
  includeUnavailable = false
} = {}) => {
  const store = await resolveStoreForRequest({ storeId, pincode, latitude, longitude, city, state });
  if (!store) {
    return { store: null, products: [] };
  }

  const products = await getStoreInventoryProducts({
    storeId: store._id,
    category,
    q,
    includeUnavailable
  });

  return { store, products };
};

export const upsertInventory = async ({
  storeId,
  productId,
  stock = 0,
  price = 0,
  discount = 0,
  isAvailable = true,
  lowStockThreshold = 5
}) => {
  const store = await Store.findById(storeId);
  if (!store || !store.isActive) throw new ApiError(404, "Active store not found");

  const product = await Product.findById(productId);
  if (!product || !product.isActive) throw new ApiError(404, "Active product not found");

  return Inventory.findOneAndUpdate(
    { storeId, productId },
    {
      $set: {
        stock: toPositiveInt(stock),
        price: toMoney(price),
        discount: toMoney(discount),
        isAvailable: Boolean(isAvailable),
        lowStockThreshold: toPositiveInt(lowStockThreshold, 5)
      }
    },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  ).populate("productId");
};

export const bulkUpsertInventory = async (items = []) => {
  if (!Array.isArray(items) || !items.length) throw new ApiError(400, "items array is required");

  const results = [];
  for (const item of items) {
    const inventory = await upsertInventory(item);
    results.push(inventory);
  }
  return results;
};

export const getLowStockInventory = async ({ storeId = "" } = {}) => {
  const match = { isAvailable: true };
  if (storeId) {
    const parsedStoreId = objectId(storeId);
    if (!parsedStoreId) throw new ApiError(400, "Invalid storeId");
    match.storeId = parsedStoreId;
  }

  const rows = await Inventory.aggregate([
    { $match: match },
    {
      $match: {
        $expr: { $lte: ["$stock", "$lowStockThreshold"] }
      }
    },
    {
      $lookup: {
        from: "products",
        localField: "productId",
        foreignField: "_id",
        as: "product"
      }
    },
    { $unwind: "$product" },
    {
      $lookup: {
        from: "stores",
        localField: "storeId",
        foreignField: "_id",
        as: "store"
      }
    },
    { $unwind: "$store" },
    { $sort: { stock: 1, updatedAt: 1 } }
  ]);

  return rows.map((row) => ({
    inventoryId: row._id,
    stock: row.stock,
    lowStockThreshold: row.lowStockThreshold,
    isAvailable: row.isAvailable,
    store: {
      _id: row.store._id,
      storeName: row.store.storeName,
      city: row.store.city,
      pincode: row.store.pincode
    },
    product: {
      _id: row.product._id,
      name: row.product.name,
      category: row.product.category,
      brand: row.product.brand,
      unit: row.product.unit
    }
  }));
};

export const prepareOrderInventoryItems = async ({ items = [], storeId }) => {
  if (!Array.isArray(items) || !items.length) throw new ApiError(400, "Cart empty");
  if (!storeId) throw new ApiError(400, "storeId is required");

  const normalized = items.map((item) => ({
    inventoryId: item.inventoryId || item.productId,
    qty: toPositiveInt(item.qty)
  }));

  if (normalized.some((item) => !item.inventoryId || !item.qty)) {
    throw new ApiError(400, "Invalid cart payload");
  }

  const inventoryIds = normalized.map((item) => item.inventoryId);
  const docs = await Inventory.find({
    _id: { $in: inventoryIds },
    storeId
  }).populate("productId");

  const map = new Map(docs.map((doc) => [String(doc._id), doc]));
  const lineItems = [];
  const stockOps = [];
  let total = 0;

  for (const entry of normalized) {
    const inventory = map.get(String(entry.inventoryId));
    if (!inventory || !inventory.productId || !inventory.productId.isActive) {
      throw new ApiError(400, "One or more products are unavailable in your store");
    }
    if (!inventory.isAvailable || inventory.stock < entry.qty) {
      throw new ApiError(400, `${inventory.productId.name} is out of stock in your area`);
    }

    const unitPrice = toMoney(inventory.price - (inventory.price * inventory.discount) / 100);
    lineItems.push({
      product: inventory.productId._id,
      inventory: inventory._id,
      name: inventory.productId.name,
      image: inventory.productId.image || "",
      qty: entry.qty,
      price: unitPrice
    });
    stockOps.push({ inventoryId: inventory._id, qty: entry.qty });
    total += unitPrice * entry.qty;
  }

  return { lineItems, stockOps, total: toMoney(total) };
};

export const applyInventoryStockUpdates = async (updates = []) => {
  for (const item of updates) {
    const updated = await Inventory.updateOne(
      { _id: item.inventoryId, stock: { $gte: item.qty } },
      { $inc: { stock: -item.qty } }
    );

    if (updated.modifiedCount === 0) {
      throw new ApiError(409, "Stock changed while placing order. Please refresh cart and try again.");
    }
  }
};
