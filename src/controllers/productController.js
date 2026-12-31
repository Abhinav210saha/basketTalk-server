import Product from "../models/Product.js";
import { uploadImageBuffer } from "../utils/cloudinaryUpload.js";
import asyncHandler from "../utils/asyncHandler.js";
import ApiError from "../utils/ApiError.js";
import { getProductsByLocation, getStoreInventoryProducts } from "../services/inventoryService.js";

const parseKeywords = (raw) => {
  if (Array.isArray(raw)) {
    return raw.map((v) => String(v).trim().toLowerCase()).filter(Boolean);
  }
  if (typeof raw === "string") {
    return raw
      .split(",")
      .map((v) => v.trim().toLowerCase())
      .filter(Boolean);
  }
  return [];
};

const escapeRegex = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const getProducts = asyncHandler(async (req, res) => {
  const query = { isActive: true };
  if (req.query.category) {
    query.category = { $regex: `^${escapeRegex(req.query.category)}$`, $options: "i" };
  }
  if (req.query.q) {
    const escaped = escapeRegex(req.query.q);
    query.$or = [
      { name: { $regex: escaped, $options: "i" } },
      { description: { $regex: escaped, $options: "i" } },
      { category: { $regex: escaped, $options: "i" } },
      { brand: { $regex: escaped, $options: "i" } },
      { searchKeywords: { $regex: escaped, $options: "i" } }
    ];
  }

  const products = await Product.find(query).sort({ createdAt: -1 });
  res.json(products);
});

export const getProductsByUserLocation = asyncHandler(async (req, res) => {
  const {
    storeId = "",
    pincode = "",
    latitude,
    longitude,
    city = "",
    state = "",
    category = "",
    q = "",
    includeUnavailable = "false"
  } = req.query;

  const { store, products } = await getProductsByLocation({
    storeId,
    pincode,
    latitude,
    longitude,
    city,
    state,
    category,
    q,
    includeUnavailable: includeUnavailable === "true"
  });

  res.json({
    store,
    products,
    total: products.length
  });
});

export const searchProductsWithinStore = asyncHandler(async (req, res) => {
  const { storeId = "", q = "", category = "", includeUnavailable = "false" } = req.query;
  if (!storeId) throw new ApiError(400, "storeId query param is required");

  const products = await getStoreInventoryProducts({
    storeId,
    q,
    category,
    includeUnavailable: includeUnavailable === "true"
  });

  res.json({
    storeId,
    products,
    total: products.length
  });
});

export const createProduct = asyncHandler(async (req, res) => {
  const payload = {
    name: req.body.name,
    description: req.body.description || "",
    category: req.body.category || "Top Picks",
    brand: req.body.brand || "Unbranded",
    unit: req.body.unit || req.body.quantityLabel || "1 unit",
    quantityLabel: req.body.quantityLabel || req.body.unit || "1 unit",
    price: Number(req.body.price || 0),
    stock: Number(req.body.stock || 0),
    searchKeywords: parseKeywords(req.body.searchKeywords),
    createdBy: req.user?.role === "store_manager" ? undefined : req.user?._id
  };

  if (!payload.name?.trim()) throw new ApiError(400, "Product name is required");

  if (req.file?.buffer) {
    const uploaded = await uploadImageBuffer(req.file.buffer, "growcityclub/products");
    payload.image = uploaded.secure_url;
  } else if (req.body.image) {
    payload.image = req.body.image;
  }

  const product = await Product.create(payload);
  res.status(201).json(product);
});

export const updateProduct = asyncHandler(async (req, res) => {
  const payload = { ...req.body };
  if (payload.searchKeywords !== undefined) payload.searchKeywords = parseKeywords(payload.searchKeywords);
  if (payload.quantityLabel && !payload.unit) payload.unit = payload.quantityLabel;
  if (payload.unit && !payload.quantityLabel) payload.quantityLabel = payload.unit;
  if (payload.price !== undefined) payload.price = Number(payload.price || 0);
  if (payload.stock !== undefined) payload.stock = Number(payload.stock || 0);

  if (req.file?.buffer) {
    const uploaded = await uploadImageBuffer(req.file.buffer, "growcityclub/products");
    payload.image = uploaded.secure_url;
  }

  const product = await Product.findByIdAndUpdate(req.params.id, payload, { new: true });
  if (!product) throw new ApiError(404, "Product not found");
  res.json(product);
});

export const deleteProduct = asyncHandler(async (req, res) => {
  const product = await Product.findById(req.params.id);
  if (!product) throw new ApiError(404, "Product not found");
  product.isActive = false;
  await product.save();
  res.json({ message: "Product removed" });
});
