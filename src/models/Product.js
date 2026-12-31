import mongoose from "mongoose";

const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, default: "", trim: true },
    image: { type: String, default: "https://images.unsplash.com/photo-1542838132-92c53300491e?w=800" },
    category: { type: String, default: "Top Picks", trim: true },
    brand: { type: String, default: "Unbranded", trim: true },
    unit: { type: String, default: "1 unit", trim: true },
    quantityLabel: { type: String, default: "1 unit", trim: true },
    price: { type: Number, default: 0 },
    stock: { type: Number, default: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    searchKeywords: [{ type: String }],
    isActive: { type: Boolean, default: true }
  },
  { timestamps: true }
);

productSchema.index({ category: 1, isActive: 1 });

export default mongoose.model("Product", productSchema);
