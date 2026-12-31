import mongoose from "mongoose";

const scrollerBannerSchema = new mongoose.Schema(
  {
    title: { type: String, default: "" },
    subtitle: { type: String, default: "" },
    image: { type: String, required: true },
    ctaText: { type: String, default: "Shop Now" },
    ctaLink: { type: String, default: "/" },
    sortOrder: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true }
  },
  { timestamps: true }
);

export default mongoose.model("ScrollerBanner", scrollerBannerSchema);
