import mongoose from "mongoose";

const riderSchema = new mongoose.Schema(
  {
    storeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Store",
      required: true,
      index: true
    },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    username: { type: String, required: true, unique: true, trim: true, lowercase: true },
    password: { type: String, required: true },
    isActive: { type: Boolean, default: true, index: true },
    isOnline: { type: Boolean, default: false, index: true },
    lastSeenAt: { type: Date, default: null }
  },
  { timestamps: true }
);

riderSchema.index({ storeId: 1, isActive: 1, name: 1 });

export default mongoose.model("Rider", riderSchema);
