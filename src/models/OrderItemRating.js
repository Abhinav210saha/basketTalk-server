import mongoose from "mongoose";

const orderItemRatingSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, index: true },
    product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
    inventory: { type: mongoose.Schema.Types.ObjectId, ref: "Inventory" },
    itemKey: { type: String, required: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, default: "", trim: true, maxlength: 500 }
  },
  { timestamps: true }
);

orderItemRatingSchema.index({ user: 1, order: 1, itemKey: 1 }, { unique: true });

export default mongoose.model("OrderItemRating", orderItemRatingSchema);
