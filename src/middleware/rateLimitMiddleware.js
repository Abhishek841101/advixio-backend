import rateLimit from "express-rate-limit";

const jsonLimitResponse = (message) => ({
  success: false,
  message,
});

export const adminLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: jsonLimitResponse(
    "Too many admin login attempts. Please wait a few minutes and try again."
  ),
});

export const authLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: jsonLimitResponse(
    "Too many login attempts. Please wait a few minutes and try again."
  ),
});

export const adminPasswordChangeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: jsonLimitResponse(
    "Too many password change attempts. Please wait a few minutes and try again."
  ),
});
