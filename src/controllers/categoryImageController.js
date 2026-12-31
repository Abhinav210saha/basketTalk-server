import CategoryImage from "../models/CategoryImage.js";
import { uploadImageBuffer } from "../utils/cloudinaryUpload.js";

export const getCategoryImages = async (_req, res) => {
  try {
    const list = await CategoryImage.find({ isActive: true }).sort({ section: 1, title: 1 });
    res.json(list);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getAllCategoryImages = async (_req, res) => {
  try {
    const list = await CategoryImage.find().sort({ section: 1, title: 1 });
    res.json(list);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const upsertCategoryImage = async (req, res) => {
  try {
    const slug = String(req.params.slug || "").trim().toLowerCase();
    const title = String(req.body.title || "").trim();
    const section = String(req.body.section || "").trim();

    if (!slug || !title || !section) {
      return res.status(400).json({ message: "Slug, title and section are required" });
    }

    let image = String(req.body.image || "").trim();
    if (req.file?.buffer) {
      const uploaded = await uploadImageBuffer(req.file.buffer, "growcityclub/category-images");
      image = uploaded.secure_url;
    }

    const existing = await CategoryImage.findOne({ slug });
    if (!image && existing?.image) image = existing.image;
    if (!image) return res.status(400).json({ message: "Category image is required" });

    const saved = await CategoryImage.findOneAndUpdate(
      { slug },
      { slug, title, section, image, isActive: true },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    res.json(saved);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
