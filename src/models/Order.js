import mongoose from "mongoose";

const orderSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    store: { type: mongoose.Schema.Types.ObjectId, ref: "Store", required: true },
    items: [
      {
        product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
        inventory: { type: mongoose.Schema.Types.ObjectId, ref: "Inventory" },
        name: String,
        image: { type: String, default: "" },
        qty: Number,
        price: Number
      }
    ],
    total: { type: Number, required: true },
    address: { type: String, required: true },
    pincode: { type: String, required: true },
    deliveryLatitude: { type: Number, default: null },
    deliveryLongitude: { type: Number, default: null },
    deliveryType: {
      type: String,
      enum: ["instant", "scheduled"],
      default: "instant"
    },
    scheduledFor: { type: String, default: "" },
    deliveryDate: { type: String, default: "" },
    deliverySlot: { type: String, default: "" },
    paymentMethod: {
      type: String,
      enum: ["cod", "online"],
      default: "cod"
    },
    paymentStatus: {
      type: String,
      enum: ["pending", "paid", "failed"],
      default: "pending"
    },
    deliveryOtp: { type: String, default: "" },
    deliveryOtpVerifiedAt: { type: Date, default: null },
    deliveryCollectedBy: {
      type: String,
      enum: ["", "cash", "online"],
      default: ""
    },
    deliveredAt: { type: Date, default: null },
    assignedRider: { type: mongoose.Schema.Types.ObjectId, ref: "Rider", default: null },
    assignedAt: { type: Date, default: null },
    assignmentStatus: {
      type: String,
      enum: ["none", "pending", "accepted", "rejected", "expired"],
      default: "none",
      index: true
    },
    assignmentResponseDeadline: { type: Date, default: null },
    assignmentResponseAt: { type: Date, default: null },
    assignmentAttempt: { type: Number, default: 0 },
    codPaymentLinkId: { type: String, default: "" },
    codPaymentLinkUrl: { type: String, default: "" },
    codPaymentQrImageUrl: { type: String, default: "" },
    codPaymentCollectedAt: { type: Date, default: null },
    razorpayOrderId: { type: String, default: "" },
    razorpayPaymentId: { type: String, default: "" },
    status: {
      type: String,
      enum: ["placed", "preparing", "out_for_delivery", "delivered", "cancelled", "confirmed", "shipped"],
      default: "placed"
    }
  },
  { timestamps: true }
);

export default mongoose.model("Order", orderSchema);
