import MainBanner from "../models/MainBanner.js";
import { uploadImageBuffer } from "../utils/cloudinaryUpload.js";

const SLOT_ORDER = { left: 1, top: 2, bottom: 3 };

const sortBySlot = (list) => list.sort((a, b) => SLOT_ORDER[a.slot] - SLOT_ORDER[b.slot]);

export const getMainBanners = async (_req, res) => {
  try {
    const banners = await MainBanner.find({ isActive: true });
    res.json(sortBySlot(banners));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getAllMainBanners = async (_req, res) => {
  try {
    const banners = await MainBanner.find();
    res.json(sortBySlot(banners));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const upsertMainBanner = async (req, res) => {
  try {
    const slot = String(req.params.slot || "").trim().toLowerCase();
    if (!["left", "top", "bottom"].includes(slot)) {
      return res.status(400).json({ message: "Invalid slot. Use left, top, or bottom" });
    }

    const title = String(req.body.title || "").trim();
    const subtitle = String(req.body.subtitle || "").trim();
    const ctaText = String(req.body.ctaText || "").trim();
    const ctaLink = String(req.body.ctaLink || "/").trim() || "/";

    const existing = await MainBanner.findOne({ slot });
    let image = existing?.image || "";

    if (req.file?.buffer) {
      const uploaded = await uploadImageBuffer(req.file.buffer, "growcityclub/main-banners");
      image = uploaded.secure_url;
    } else if (typeof req.body.image === "string" && req.body.image.trim()) {
      image = req.body.image.trim();
    }

    if (!image) return res.status(400).json({ message: "Banner image is required" });

    const saved = await MainBanner.findOneAndUpdate(
      { slot },
      { slot, title, subtitle, ctaText, ctaLink, image, isActive: true },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    res.json(saved);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const toggleMainBanner = async (req, res) => {
  try {
    const slot = String(req.params.slot || "").trim().toLowerCase();
    const banner = await MainBanner.findOne({ slot });
    if (!banner) return res.status(404).json({ message: "Main banner not found for this slot" });

    banner.isActive = !banner.isActive;
    await banner.save();
    res.json(banner);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
