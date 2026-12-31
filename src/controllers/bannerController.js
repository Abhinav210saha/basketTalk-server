import Banner from "../models/Banner.js";
import { uploadImageBuffer } from "../utils/cloudinaryUpload.js";

export const getBanners = async (_req, res) => {
  try {
    const banners = await Banner.find({ isActive: true }).sort({ createdAt: -1 });
    res.json(banners);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getAllBanners = async (_req, res) => {
  try {
    const banners = await Banner.find().sort({ createdAt: -1 });
    res.json(banners);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const createBanner = async (req, res) => {
  try {
    if (!req.file?.buffer) return res.status(400).json({ message: "Banner image is required" });

    const uploaded = await uploadImageBuffer(req.file.buffer, "growcityclub/banners");

    const banner = await Banner.create({
      title: String(req.body.title || "").trim(),
      subtitle: String(req.body.subtitle || "").trim(),
      ctaText: String(req.body.ctaText || "Shop Now").trim(),
      ctaLink: String(req.body.ctaLink || "/").trim() || "/",
      image: uploaded.secure_url
    });

    res.status(201).json(banner);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const updateBanner = async (req, res) => {
  try {
    const payload = {
      ...req.body,
      title: String(req.body.title || "").trim(),
      subtitle: String(req.body.subtitle || "").trim(),
      ctaText: String(req.body.ctaText || "Shop Now").trim(),
      ctaLink: String(req.body.ctaLink || "/").trim() || "/"
    };

    if (req.file?.buffer) {
      const uploaded = await uploadImageBuffer(req.file.buffer, "growcityclub/banners");
      payload.image = uploaded.secure_url;
    }

    const banner = await Banner.findByIdAndUpdate(req.params.id, payload, { new: true });
    if (!banner) return res.status(404).json({ message: "Banner not found" });
    res.json(banner);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const deleteBanner = async (req, res) => {
  try {
    const banner = await Banner.findById(req.params.id);
    if (!banner) return res.status(404).json({ message: "Banner not found" });
    await banner.deleteOne();
    res.json({ message: "Banner deleted" });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const toggleBanner = async (req, res) => {
  try {
    const banner = await Banner.findById(req.params.id);
    if (!banner) return res.status(404).json({ message: "Banner not found" });

    banner.isActive = !banner.isActive;
    await banner.save();
    res.json(banner);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
