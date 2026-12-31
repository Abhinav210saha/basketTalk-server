import Inventory from "../models/Inventory.js";
import asyncHandler from "../utils/asyncHandler.js";
import ApiError from "../utils/ApiError.js";
import {
  bulkUpsertInventory,
  getLowStockInventory,
  getStoreInventoryProducts,
  upsertInventory
} from "../services/inventoryService.js";

const toNonNegative = (value, fallback = 0) => {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, num);
};

const getStoreScope = (req, requestedStoreId = "") => {
  if (req.user?.role === "store_manager") return String(req.storeManager?.storeId?._id || req.user.storeId || "");
  return String(requestedStoreId || "");
};

const assertManagerOwnsInventory = (req, inventory) => {
  if (req.user?.role !== "store_manager") return;
  const managerStoreId = String(req.storeManager?.storeId?._id || req.user.storeId || "");
  if (String(inventory.storeId) !== managerStoreId) {
    throw new ApiError(403, "You can manage inventory for your assigned store only");
  }
};

export const assignProductToStore = asyncHandler(async (req, res) => {
  const {
    storeId,
    productId,
    stock = 0,
    price = 0,
    discount = 0,
    isAvailable = true,
    lowStockThreshold = 5
  } = req.body;

  const targetStoreId = getStoreScope(req, storeId);
  if (!targetStoreId) throw new ApiError(400, "storeId is required");

  const normalizedDiscount = req.user?.role === "store_manager" ? 0 : discount;

  const inventory = await upsertInventory({
    storeId: targetStoreId,
    productId,
    stock,
    price,
    discount: normalizedDiscount,
    isAvailable,
    lowStockThreshold
  });

  res.status(201).json(inventory);
});

export const updateInventoryStock = asyncHandler(async (req, res) => {
  const inventory = await Inventory.findById(req.params.id);
  if (!inventory) throw new ApiError(404, "Inventory record not found");
  assertManagerOwnsInventory(req, inventory);

  inventory.stock = toNonNegative(req.body.stock, inventory.stock);
  if (req.body.lowStockThreshold !== undefined) {
    inventory.lowStockThreshold = toNonNegative(req.body.lowStockThreshold, inventory.lowStockThreshold);
  }
  if (req.body.isAvailable !== undefined) {
    inventory.isAvailable = Boolean(req.body.isAvailable);
  }
  await inventory.save();

  res.json(inventory);
});

export const updateInventoryPricing = asyncHandler(async (req, res) => {
  const inventory = await Inventory.findById(req.params.id);
  if (!inventory) throw new ApiError(404, "Inventory record not found");
  assertManagerOwnsInventory(req, inventory);

  if (req.body.price !== undefined) inventory.price = toNonNegative(req.body.price, inventory.price);
  if (req.body.discount !== undefined) {
    if (req.user?.role === "store_manager") {
      throw new ApiError(403, "Only admin can update discount");
    }
    inventory.discount = toNonNegative(req.body.discount, inventory.discount);
  }
  await inventory.save();

  res.json(inventory);
});

export const bulkInventoryUpload = asyncHandler(async (req, res) => {
  const items = (req.body.items || []).map((item) => ({
    ...item,
    storeId: getStoreScope(req, item.storeId),
    discount: req.user?.role === "store_manager" ? 0 : item.discount
  }));
  const result = await bulkUpsertInventory(items);
  res.status(201).json({
    message: "Bulk inventory upload complete",
    updatedCount: result.length
  });
});

export const getStoreInventory = asyncHandler(async (req, res) => {
  const { storeId = "", category = "", q = "", includeUnavailable = "false" } = req.query;
  const targetStoreId = getStoreScope(req, storeId);
  if (!targetStoreId) throw new ApiError(400, "storeId query param is required");

  const products = await getStoreInventoryProducts({
    storeId: targetStoreId,
    category,
    q,
    includeUnavailable: includeUnavailable === "true"
  });

  res.json({
    storeId: targetStoreId,
    products,
    total: products.length
  });
});

export const removeProductFromStore = asyncHandler(async (req, res) => {
  const inventory = await Inventory.findById(req.params.id);
  if (!inventory) throw new ApiError(404, "Inventory record not found");
  assertManagerOwnsInventory(req, inventory);
  await inventory.deleteOne();
  res.json({ message: "Product removed from store inventory" });
});

export const lowStockProducts = asyncHandler(async (req, res) => {
  const data = await getLowStockInventory({ storeId: getStoreScope(req, req.query.storeId || "") });
  res.json({
    total: data.length,
    items: data
  });
});

export const getInventoryMatrix = asyncHandler(async (req, res) => {
  const query = {};
  if (req.user?.role === "store_manager") {
    query.storeId = req.storeManager?.storeId?._id || req.user.storeId;
  }

  const rows = await Inventory.find(query)
    .populate("storeId", "storeName city pincode isActive")
    .populate("productId", "name category unit quantityLabel isActive")
    .sort({ updatedAt: -1 });

  const data = rows.map((row) => ({
    inventoryId: row._id,
    stock: row.stock,
    price: row.price,
    discount: row.discount,
    isAvailable: row.isAvailable,
    lowStockThreshold: row.lowStockThreshold,
    updatedAt: row.updatedAt,
    store: row.storeId
      ? {
        _id: row.storeId._id,
        storeName: row.storeId.storeName,
        city: row.storeId.city,
        pincode: row.storeId.pincode,
        isActive: row.storeId.isActive
      }
      : null,
    product: row.productId
      ? {
        _id: row.productId._id,
        name: row.productId.name,
        category: row.productId.category,
        unit: row.productId.unit || row.productId.quantityLabel || "1 unit",
        isActive: row.productId.isActive
      }
      : null
  }));

  res.json({
    total: data.length,
    items: data
  });
});
