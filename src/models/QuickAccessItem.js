import mongoose from "mongoose";

const quickAccessItemSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    icon: { type: String, default: "" },
    ctaLink: { type: String, required: true, trim: true, default: "/" },
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true }
  },
  { timestamps: true }
);

export default mongoose.model("QuickAccessItem", quickAccessItemSchema);
