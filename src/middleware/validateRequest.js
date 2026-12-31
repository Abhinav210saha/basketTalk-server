import ApiError from "../utils/ApiError.js";

const getSource = (req, source) => {
  if (source === "query") return req.query;
  if (source === "params") return req.params;
  return req.body;
};

export const requireFields = (fields = [], source = "body") => (req, _res, next) => {
  const payload = getSource(req, source);
  const missing = fields.filter((field) => {
    const value = payload?.[field];
    return value === undefined || value === null || String(value).trim() === "";
  });

  if (missing.length) {
    throw new ApiError(400, `Missing required field(s): ${missing.join(", ")}`);
  }

  next();
};

export const validatePincode = (field = "pincode", source = "body") => (req, _res, next) => {
  const payload = getSource(req, source);
  const raw = String(payload?.[field] || "");
  const pincode = raw.replace(/\D/g, "").slice(0, 6);

  if (pincode.length !== 6) {
    throw new ApiError(400, `${field} must be a valid 6 digit pincode`);
  }

  if (source === "query") req.query[field] = pincode;
  else if (source === "params") req.params[field] = pincode;
  else req.body[field] = pincode;

  next();
};
