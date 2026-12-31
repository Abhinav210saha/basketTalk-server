import QuickAccessItem from "../models/QuickAccessItem.js";

const cleanText = (value = "") => String(value || "").trim();
const DEFAULT_QUICK_ACCESS_ITEMS = [
  { title: "All", icon: "\uD83D\uDED2", ctaLink: "/search", sortOrder: 0 },
  { title: "Fresh", icon: "\uD83C\uDF49", ctaLink: "/quick/fresh", sortOrder: 1 },
  { title: "Milk&Bread", icon: "\uD83E\uDD5B", ctaLink: "/quick/milk-bread", sortOrder: 2 },
  { title: "Groceries", icon: "\uD83E\uDDFA", ctaLink: "/quick/groceries", sortOrder: 3 },
  { title: "Sips&Bites", icon: "\uD83E\uDD64", ctaLink: "/quick/sips-bites", sortOrder: 4 },
  { title: "Snacks", icon: "\uD83C\uDF7F", ctaLink: "/quick/snacks", sortOrder: 5 }
];

const ensureQuickAccessSeeded = async () => {
  const count = await QuickAccessItem.countDocuments();
  if (count > 0) return;
  await QuickAccessItem.insertMany(DEFAULT_QUICK_ACCESS_ITEMS);
};

export const getQuickAccessItems = async (_req, res) => {
  try {
    await ensureQuickAccessSeeded();
    const items = await QuickAccessItem.find({ isActive: true }).sort({ sortOrder: 1, createdAt: 1 });
    res.json(items);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const getAllQuickAccessItems = async (_req, res) => {
  try {
    await ensureQuickAccessSeeded();
    const items = await QuickAccessItem.find().sort({ sortOrder: 1, createdAt: 1 });
    res.json(items);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const createQuickAccessItem = async (req, res) => {
  try {
    const title = cleanText(req.body.title);
    const ctaLink = cleanText(req.body.ctaLink || "/") || "/";
    const icon = cleanText(req.body.icon || "");
    const sortOrder = Number(req.body.sortOrder || 0);

    if (!title) return res.status(400).json({ message: "Title is required" });

    const item = await QuickAccessItem.create({
      title,
      ctaLink,
      icon,
      sortOrder: Number.isFinite(sortOrder) ? sortOrder : 0
    });
    res.status(201).json(item);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const updateQuickAccessItem = async (req, res) => {
  try {
    const derivedTitle = cleanText(req.body.title || req.body.label || "");
    const payload = {
      title: derivedTitle,
      ctaLink: cleanText(req.body.ctaLink || "/") || "/",
      icon: cleanText(req.body.icon || ""),
      sortOrder: Number.isFinite(Number(req.body.sortOrder)) ? Number(req.body.sortOrder) : 0
    };

    if (!payload.title) return res.status(400).json({ message: "Title is required" });

    const item = await QuickAccessItem.findByIdAndUpdate(req.params.id, payload, { new: true });
    if (!item) return res.status(404).json({ message: "Quick access item not found" });
    res.json(item);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const toggleQuickAccessItem = async (req, res) => {
  try {
    const item = await QuickAccessItem.findById(req.params.id);
    if (!item) return res.status(404).json({ message: "Quick access item not found" });
    item.isActive = !item.isActive;
    await item.save();
    res.json(item);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

export const deleteQuickAccessItem = async (req, res) => {
  try {
    const item = await QuickAccessItem.findById(req.params.id);
    if (!item) return res.status(404).json({ message: "Quick access item not found" });
    await item.deleteOne();
    res.json({ message: "Quick access item deleted" });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
