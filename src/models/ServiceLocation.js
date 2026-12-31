import mongoose from "mongoose";

const serviceLocationSchema = new mongoose.Schema(
  {
    pincode: { type: String, required: true, unique: true },
    city: { type: String, required: true },
    areaName: { type: String, required: true },
    isActive: { type: Boolean, default: true }
  },
  { timestamps: true }
);

export default mongoose.model("ServiceLocation", serviceLocationSchema);
