import ApiError from "../utils/ApiError.js";

export const notFound = (req, _res, next) => {
  next(new ApiError(404, `Route not found: ${req.originalUrl}`));
};

export const errorHandler = (err, _req, res, _next) => {
  const status = err?.statusCode || 500;
  const message = err?.message || "Server error";

  if (status >= 500) {
    console.error("[SERVER_ERROR]", err);
  }

  res.status(status).json({
    message,
    ...(process.env.NODE_ENV === "development" ? { stack: err?.stack } : {})
  });
};
