import mongoose from "mongoose";

const inventorySchema = new mongoose.Schema(
  {
    storeId: { type: mongoose.Schema.Types.ObjectId, ref: "Store", required: true, index: true },
    productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true, index: true },
    stock: { type: Number, default: 0, min: 0 },
    price: { type: Number, required: true, min: 0 },
    discount: { type: Number, default: 0, min: 0, max: 100 },
    isAvailable: { type: Boolean, default: true, index: true },
    lowStockThreshold: { type: Number, default: 5, min: 0 }
  },
  { timestamps: true }
);

inventorySchema.index({ storeId: 1, productId: 1 }, { unique: true });
inventorySchema.index({ storeId: 1, isAvailable: 1, stock: 1 });
inventorySchema.index({ productId: 1, isAvailable: 1 });

export default mongoose.model("Inventory", inventorySchema);
