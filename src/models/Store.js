import mongoose from "mongoose";

const storeSchema = new mongoose.Schema(
  {
    storeName: { type: String, required: true, trim: true },
    city: { type: String, required: true, trim: true, index: true },
    state: { type: String, required: true, trim: true },
    pincode: { type: String, required: true, trim: true, index: true },
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true },
    location: {
      type: { type: String, enum: ["Point"], default: "Point" },
      coordinates: { type: [Number], default: [0, 0] }
    },
    deliveryRadius: { type: Number, default: 8, min: 1 },
    paymentMode: { type: String, enum: ["both", "cod", "online"], default: "both" },
    isActive: { type: Boolean, default: true }
  },
  { timestamps: true }
);

storeSchema.index({ location: "2dsphere" });
storeSchema.index({ city: 1, state: 1, isActive: 1 });
storeSchema.index({ pincode: 1, isActive: 1 });

storeSchema.pre("validate", function setLocationPoint(next) {
  if (Number.isFinite(this.longitude) && Number.isFinite(this.latitude)) {
    this.location = { type: "Point", coordinates: [this.longitude, this.latitude] };
  }
  next();
});

export default mongoose.model("Store", storeSchema);
