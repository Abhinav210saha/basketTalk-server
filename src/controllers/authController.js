import bcrypt from "bcryptjs";
import crypto from "crypto";
import User from "../models/User.js";
import StoreManager from "../models/StoreManager.js";
import Rider from "../models/Rider.js";
import { signToken } from "../utils/token.js";
import { isBrevoConfigured, sendPasswordResetEmail } from "../utils/brevoEmail.js";

const normalizePhone = (value = "") => {
  const digits = value.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  return digits;
};
const normalizeEmail = (value = "") => value.trim().toLowerCase();
const isEmailFormat = (value = "") => value.includes("@");
const cleanText = (value = "") => String(value || "").trim();
const cleanPincode = (value = "") => cleanText(value).replace(/\D/g, "").slice(0, 6);

const normalizeAddresses = (addresses = []) => {
  const list = Array.isArray(addresses) ? addresses : [];
  const normalized = list.map((entry) => ({
    _id: entry?._id || entry?.id || undefined,
    label: cleanText(entry.label) || "Home",
    flatAndBlock: cleanText(entry.flatAndBlock),
    societyAddress: cleanText(entry.societyAddress),
    city: cleanText(entry.city),
    state: cleanText(entry.state),
    pincode: cleanPincode(entry.pincode),
    landmark: cleanText(entry.landmark),
    isDefault: Boolean(entry.isDefault)
  }));

  if (!normalized.length) return normalized;
  const defaultIndex = normalized.findIndex((entry) => entry.isDefault);
  if (defaultIndex === -1) normalized[0].isDefault = true;
  else {
    normalized.forEach((entry, index) => {
      entry.isDefault = index === defaultIndex;
    });
  }

  return normalized;
};

const toSafeUser = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  role: user.role,
  locationPincode: user.locationPincode,
  addresses: normalizeAddresses(user.addresses || [])
});

const toSafeStoreManager = (manager) => ({
  id: manager._id,
  role: "store_manager",
  username: manager.username,
  storeId: manager.storeId?._id || manager.storeId,
  store: manager.storeId && manager.storeId.storeName
    ? {
      _id: manager.storeId._id,
      storeName: manager.storeId.storeName,
      city: manager.storeId.city,
      state: manager.storeId.state,
      pincode: manager.storeId.pincode,
      isActive: manager.storeId.isActive
    }
    : null
});

const toSafeRider = (rider) => ({
  id: rider._id,
  role: "rider",
  name: rider.name,
  phone: rider.phone,
  username: rider.username,
  isOnline: Boolean(rider.isOnline && rider.lastSeenAt && Date.now() - new Date(rider.lastSeenAt).getTime() <= 45000),
  lastSeenAt: rider.lastSeenAt || null,
  storeId: rider.storeId?._id || rider.storeId,
  store: rider.storeId && rider.storeId.storeName
    ? {
      _id: rider.storeId._id,
      storeName: rider.storeId.storeName,
      city: rider.storeId.city,
      state: rider.storeId.state,
      pincode: rider.storeId.pincode,
      isActive: rider.storeId.isActive
    }
    : null
});

export const register = async (req, res) => {
  try {
    const { name, email, phone, password } = req.body;
    const normalizedEmail = normalizeEmail(email);
    const normalizedPhone = normalizePhone(phone);

    if (!name || !normalizedEmail || !normalizedPhone || !password) {
      return res.status(400).json({ message: "Name, email, phone and password are required" });
    }
    if (normalizedPhone.length !== 10) {
      return res.status(400).json({ message: "Phone number must be 10 digits" });
    }

    const emailExists = await User.findOne({ email: normalizedEmail });
    if (emailExists) return res.status(400).json({ message: "Email already registered" });
    const phoneExists = await User.findOne({ phone: normalizedPhone });
    if (phoneExists) return res.status(400).json({ message: "Phone number already registered" });

    const hashed = await bcrypt.hash(password, 10);
    const user = await User.create({ name, email: normalizedEmail, phone: normalizedPhone, password: hashed });
    const token = signToken({ id: user._id, role: user.role });

    res.status(201).json({
      token,
      user: toSafeUser(user)
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const login = async (req, res) => {
  try {
    const { identifier, email, phone, password } = req.body;
    const rawIdentifier = identifier || email || phone;
    if (!rawIdentifier || !password) return res.status(400).json({ message: "Identifier and password are required" });

    const query = isEmailFormat(rawIdentifier)
      ? { email: normalizeEmail(rawIdentifier) }
      : { phone: normalizePhone(rawIdentifier) };
    if (!query.email && !query.phone) return res.status(400).json({ message: "Invalid email or phone format" });

    const user = await User.findOne(query);
    if (!user) return res.status(400).json({ message: "Invalid credentials" });

    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(400).json({ message: "Invalid credentials" });

    const token = signToken({ id: user._id, role: user.role });
    res.json({
      token,
      user: toSafeUser(user)
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};


export const requestPasswordReset = async (req, res) => {
  const email = normalizeEmail(String(req.body?.email || ""));
  if (!email || !isEmailFormat(email)) {
    return res.status(400).json({ message: "Enter a valid email address" });
  }
  if (!isBrevoConfigured()) {
    return res.status(503).json({ message: "Password reset email is not configured yet. Please try again later." });
  }

  const genericMessage = "If an account exists for that email, a password reset link will be sent.";
  const user = await User.findOne({ email, role: "customer", deletedAt: null })
    .select("+passwordResetTokenHash +passwordResetExpiresAt +passwordResetRequestedAt");
  if (!user) return res.json({ message: genericMessage });

  if (user.passwordResetRequestedAt && Date.now() - new Date(user.passwordResetRequestedAt).getTime() < 60000) {
    return res.json({ message: genericMessage });
  }

  const token = crypto.randomBytes(32).toString("hex");
  user.passwordResetTokenHash = crypto.createHash("sha256").update(token).digest("hex");
  user.passwordResetExpiresAt = new Date(Date.now() + 30 * 60 * 1000);
  user.passwordResetRequestedAt = new Date();
  await user.save();

  const resetUrl = new URL("/reset-password", process.env.CLIENT_URL || "http://localhost:5173");
  resetUrl.searchParams.set("token", token);
  try {
    await sendPasswordResetEmail({ to: user.email, name: user.name, resetUrl: resetUrl.toString() });
    return res.json({ message: genericMessage });
  } catch (error) {
    user.passwordResetTokenHash = "";
    user.passwordResetExpiresAt = null;
    user.passwordResetRequestedAt = null;
    await user.save();
    console.error("Password reset email could not be sent:", error.message);
    return res.status(503).json({ message: "We could not send the reset email right now. Please try again later." });
  }
};

export const resetPassword = async (req, res) => {
  const token = String(req.body?.token || "").trim();
  const password = String(req.body?.password || "");
  if (!token || !password) return res.status(400).json({ message: "Reset link and new password are required" });
  if (password.length < 8) return res.status(400).json({ message: "Password must be at least 8 characters" });

  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const user = await User.findOne({
    passwordResetTokenHash: tokenHash,
    passwordResetExpiresAt: { $gt: new Date() },
    deletedAt: null,
    role: "customer"
  }).select("+passwordResetTokenHash +passwordResetExpiresAt +password");
  if (!user) return res.status(400).json({ message: "This reset link is invalid or has expired. Request a new one." });

  user.password = await bcrypt.hash(password, 10);
  user.passwordResetTokenHash = "";
  user.passwordResetExpiresAt = null;
  user.passwordResetRequestedAt = null;
  await user.save();
  return res.json({ message: "Password updated. You can now log in." });
};

export const changeMyPassword = async (req, res) => {
  if (req.user?.role !== "customer") return res.status(403).json({ message: "Customer account required" });
  const currentPassword = String(req.body?.currentPassword || "");
  const newPassword = String(req.body?.newPassword || "");
  if (!currentPassword || !newPassword) return res.status(400).json({ message: "Current and new passwords are required" });
  if (newPassword.length < 8) return res.status(400).json({ message: "New password must be at least 8 characters" });

  const user = await User.findById(req.user._id);
  if (!user || user.deletedAt) return res.status(401).json({ message: "Account not found" });
  if (!await bcrypt.compare(currentPassword, user.password)) {
    return res.status(400).json({ message: "Current password is incorrect" });
  }
  user.password = await bcrypt.hash(newPassword, 10);
  user.passwordResetTokenHash = "";
  user.passwordResetExpiresAt = null;
  user.passwordResetRequestedAt = null;
  await user.save();
  return res.json({ message: "Password changed successfully" });
};

export const deleteMyAccount = async (req, res) => {
  if (req.user?.role !== "customer") return res.status(403).json({ message: "Customer account required" });
  const currentPassword = String(req.body?.password || "");
  const confirmation = String(req.body?.confirmation || "");
  if (!currentPassword) return res.status(400).json({ message: "Enter your current password to delete the account" });
  if (confirmation !== "DELETE") return res.status(400).json({ message: "Type DELETE to confirm account deletion" });

  const user = await User.findById(req.user._id);
  if (!user || user.deletedAt) return res.status(401).json({ message: "Account not found" });
  if (!await bcrypt.compare(currentPassword, user.password)) {
    return res.status(400).json({ message: "Password is incorrect" });
  }

  // Keep historical order and rating references intact while removing identifying account data.
  user.name = "Deleted customer";
  user.email = `deleted-${user._id}@account.invalid`;
  user.phone = undefined;
  user.addresses = [];
  user.locationPincode = "";
  user.password = await bcrypt.hash(crypto.randomBytes(48).toString("hex"), 10);
  user.deletedAt = new Date();
  user.passwordResetTokenHash = "";
  user.passwordResetExpiresAt = null;
  user.passwordResetRequestedAt = null;
  await user.save();
  return res.json({ message: "Account deleted and personal details removed" });
};

export const setupAdmin = async (req, res) => {
  try {
    const { key, name, email, phone, password } = req.body;
    const normalizedEmail = normalizeEmail(email);
    const normalizedPhone = normalizePhone(phone || "");
    if (key !== process.env.ADMIN_SETUP_KEY) return res.status(403).json({ message: "Invalid setup key" });
    if (!name || !normalizedEmail || !password) return res.status(400).json({ message: "Name, email and password are required" });

    const exists = await User.findOne({ email: normalizedEmail });
    if (exists) return res.status(400).json({ message: "Email already registered" });
    if (normalizedPhone) {
      const phoneExists = await User.findOne({ phone: normalizedPhone });
      if (phoneExists) return res.status(400).json({ message: "Phone number already registered" });
    }

    const hashed = await bcrypt.hash(password, 10);
    const user = await User.create({
      name,
      email: normalizedEmail,
      phone: normalizedPhone || undefined,
      password: hashed,
      role: "admin"
    });
    const token = signToken({ id: user._id, role: user.role });

    res.status(201).json({
      token,
      user: toSafeUser(user)
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const me = async (req, res) => {
  if (req.rider) {
    return res.json({ user: toSafeRider(req.rider) });
  }
  if (req.storeManager) {
    return res.json({ user: toSafeStoreManager(req.storeManager) });
  }
  res.json({ user: toSafeUser(req.user) });
};

export const loginStoreManager = async (req, res) => {
  try {
    const username = cleanText(req.body?.username).toLowerCase();
    const password = String(req.body?.password || "");
    if (!username || !password) {
      return res.status(400).json({ message: "Username and password are required" });
    }

    const manager = await StoreManager.findOne({ username }).populate(
      "storeId",
      "storeName city state pincode isActive"
    );
    if (!manager || !manager.isActive || !manager.storeId?.isActive) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    const ok = await bcrypt.compare(password, manager.password);
    if (!ok) return res.status(400).json({ message: "Invalid credentials" });

    const token = signToken({
      id: manager._id,
      role: "store_manager",
      storeId: manager.storeId._id
    });

    res.json({
      token,
      user: toSafeStoreManager(manager)
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const loginRider = async (req, res) => {
  try {
    const username = cleanText(req.body?.username).toLowerCase();
    const password = String(req.body?.password || "");
    if (!username || !password) {
      return res.status(400).json({ message: "Username and password are required" });
    }

    const rider = await Rider.findOne({ username }).populate(
      "storeId",
      "storeName city state pincode isActive"
    );
    if (!rider || !rider.isActive || !rider.storeId?.isActive) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    const ok = await bcrypt.compare(password, rider.password);
    if (!ok) return res.status(400).json({ message: "Invalid credentials" });

    const token = signToken({
      id: rider._id,
      role: "rider",
      storeId: rider.storeId._id
    });

    res.json({
      token,
      user: toSafeRider(rider)
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getAddresses = async (req, res) => {
  res.json({ addresses: normalizeAddresses(req.user.addresses || []) });
};

export const addAddress = async (req, res) => {
  const { label, flatAndBlock, societyAddress, city, state, pincode, landmark, isDefault = false } = req.body || {};

  if (!cleanText(flatAndBlock)) return res.status(400).json({ message: "Flat no and block is required" });
  if (!cleanText(societyAddress)) return res.status(400).json({ message: "Society address is required" });
  if (!cleanText(city)) return res.status(400).json({ message: "City is required" });
  if (!cleanText(state)) return res.status(400).json({ message: "State is required" });
  if (cleanPincode(pincode).length !== 6) return res.status(400).json({ message: "Valid 6 digit pincode is required" });

  const next = [...(req.user.addresses || []), {
    label: cleanText(label) || "Home",
    flatAndBlock: cleanText(flatAndBlock),
    societyAddress: cleanText(societyAddress),
    city: cleanText(city),
    state: cleanText(state),
    pincode: cleanPincode(pincode),
    landmark: cleanText(landmark),
    isDefault: Boolean(isDefault)
  }];

  req.user.addresses = normalizeAddresses(next);
  await req.user.save();
  res.status(201).json({ addresses: normalizeAddresses(req.user.addresses || []) });
};

export const deleteAddress = async (req, res) => {
  const id = String(req.params.id || "");
  const next = (req.user.addresses || []).filter((entry) => String(entry._id) !== id);
  req.user.addresses = normalizeAddresses(next);
  await req.user.save();
  res.json({ addresses: normalizeAddresses(req.user.addresses || []) });
};

export const setDefaultAddress = async (req, res) => {
  const id = String(req.params.id || "");
  const mapped = (req.user.addresses || []).map((entry) => ({
    ...entry.toObject(),
    isDefault: String(entry._id) === id
  }));
  req.user.addresses = normalizeAddresses(mapped);
  await req.user.save();
  res.json({ addresses: normalizeAddresses(req.user.addresses || []) });
};
