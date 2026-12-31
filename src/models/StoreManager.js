import mongoose from "mongoose";

const storeManagerSchema = new mongoose.Schema(
  {
    storeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Store",
      required: true,
      unique: true,
      index: true
    },
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true
    },
    password: { type: String, required: true },
    isActive: { type: Boolean, default: true, index: true }
  },
  { timestamps: true }
);

storeManagerSchema.index({ username: 1, isActive: 1 });

export default mongoose.model("StoreManager", storeManagerSchema);
