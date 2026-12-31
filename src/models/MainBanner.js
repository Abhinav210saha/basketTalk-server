import mongoose from "mongoose";

const mainBannerSchema = new mongoose.Schema(
  {
    slot: {
      type: String,
      enum: ["left", "top", "bottom"],
      required: true,
      unique: true
    },
    title: { type: String, default: "" },
    subtitle: { type: String, default: "" },
    image: { type: String, required: true },
    ctaText: { type: String, default: "" },
    ctaLink: { type: String, default: "/" },
    isActive: { type: Boolean, default: true }
  },
  { timestamps: true }
);

export default mongoose.model("MainBanner", mainBannerSchema);
