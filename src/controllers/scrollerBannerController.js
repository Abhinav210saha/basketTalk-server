import ScrollerBanner from "../models/ScrollerBanner.js";
import { uploadImageBuffer } from "../utils/cloudinaryUpload.js";

export const getScrollerBanners = async (_req, res) => {
  try {
    const banners = await ScrollerBanner.find({ isActive: true }).sort({ sortOrder: 1, createdAt: -1 });
    res.json(banners);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getAllScrollerBanners = async (_req, res) => {
  try {
    const banners = await ScrollerBanner.find().sort({ sortOrder: 1, createdAt: -1 });
    res.json(banners);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const createScrollerBanner = async (req, res) => {
  try {
    if (!req.file?.buffer) return res.status(400).json({ message: "Banner image is required" });

    const uploaded = await uploadImageBuffer(req.file.buffer, "growcityclub/scroller-banners");
    const sortOrder = Number(req.body.sortOrder);

    const banner = await ScrollerBanner.create({
      title: String(req.body.title || "").trim(),
      subtitle: String(req.body.subtitle || "").trim(),
      ctaText: String(req.body.ctaText || "Shop Now").trim(),
      ctaLink: String(req.body.ctaLink || "/").trim() || "/",
      sortOrder: Number.isFinite(sortOrder) ? sortOrder : 0,
      image: uploaded.secure_url
    });

    res.status(201).json(banner);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const updateScrollerBanner = async (req, res) => {
  try {
    const payload = {
      title: String(req.body.title || "").trim(),
      subtitle: String(req.body.subtitle || "").trim(),
      ctaText: String(req.body.ctaText || "Shop Now").trim(),
      ctaLink: String(req.body.ctaLink || "/").trim() || "/",
      sortOrder: Number.isFinite(Number(req.body.sortOrder)) ? Number(req.body.sortOrder) : 0
    };

    if (req.file?.buffer) {
      const uploaded = await uploadImageBuffer(req.file.buffer, "growcityclub/scroller-banners");
      payload.image = uploaded.secure_url;
    }

    const banner = await ScrollerBanner.findByIdAndUpdate(req.params.id, payload, { new: true });
    if (!banner) return res.status(404).json({ message: "Scroller banner not found" });

    res.json(banner);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const deleteScrollerBanner = async (req, res) => {
  try {
    const banner = await ScrollerBanner.findById(req.params.id);
    if (!banner) return res.status(404).json({ message: "Scroller banner not found" });
    await banner.deleteOne();
    res.json({ message: "Scroller banner deleted" });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const toggleScrollerBanner = async (req, res) => {
  try {
    const banner = await ScrollerBanner.findById(req.params.id);
    if (!banner) return res.status(404).json({ message: "Scroller banner not found" });
    banner.isActive = !banner.isActive;
    await banner.save();
    res.json(banner);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
