/**
 * Project: Exclusive Drop API
 * Developer: Ilya Zeldner
 * Stack: Express 5 + Mongoose + Zod
 */

import express, { ErrorRequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import mongoose, { Schema } from "mongoose";
import dotenv from "dotenv";
import { z } from "zod";

dotenv.config({ quiet: true }); // Load .env without printing tips

// CONFIGURATION
const PORT = Number(process.env.PORT) || 5000;
const MONGO_URI = process.env.MONGO_URI;
const MAX_SPOTS = 5;

// DATABASE MODEL
interface Order {
  email: string;
  createdAt: Date;
}

const orderSchema = new Schema<Order>({
  // unique: MongoDB itself rejects a second order with the same email
  email: { type: String, required: true, unique: true },
  createdAt: { type: Date, default: Date.now },
});

const OrderModel = mongoose.model("Order", orderSchema);

// MongoDB reports a broken "unique" rule with error code 11000
const isDuplicateKeyError = (err: unknown) =>
  err instanceof mongoose.mongo.MongoServerError && err.code === 11000;

// VALIDATION (ZOD)
const INVALID_EMAIL = "Please enter a valid email address";

const BuySchema = z.object({
  // Clean the text first, then check that the result is a real email address
  email: z
    .string(INVALID_EMAIL)
    .trim()
    .toLowerCase()
    .pipe(z.email(INVALID_EMAIL)),
});

// APP AND MIDDLEWARE
const app = express();

app.use(helmet()); // Security headers
app.use(morgan("dev")); // Request logging
app.use(cors());
app.use(express.json()); // Parse JSON request bodies

// API responses must always be fresh, never cached by the browser
app.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

// Each client may try to buy at most 10 times per minute
const buyLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many attempts. Please wait 1 minute.",
  },
});

// API ROUTES
// Express 5 forwards any error thrown in an async handler to the error
// handler at the bottom of this file, so the routes need no try/catch.

// Get the current campaign status
app.get("/api/status", async (_req, res) => {
  const count = await OrderModel.countDocuments();
  res.json({
    remaining: Math.max(0, MAX_SPOTS - count),
    soldOut: count >= MAX_SPOTS,
  });
});

// Admin view: get all orders, newest first
app.get("/api/orders", async (_req, res) => {
  const orders = await OrderModel.find().sort({ createdAt: -1 });
  res.json(orders);
});

// Main action: claim a spot
app.post("/api/buy", buyLimiter, async (req, res) => {
  const result = BuySchema.safeParse(req.body);

  if (!result.success) {
    const message = result.error.issues[0]?.message ?? "Invalid input provided";
    res.status(400).json({ success: false, message });
    return;
  }

  const { email } = result.data;

  const count = await OrderModel.countDocuments();
  if (count >= MAX_SPOTS) {
    res.status(409).json({ success: false, message: "Campaign Sold Out!" });
    return;
  }

  try {
    await OrderModel.create({ email });
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      res.status(409).json({
        success: false,
        message: "This email is already registered!",
      });
      return;
    }
    throw err; // Anything else goes to the error handler
  }

  res.status(201).json({ success: true, message: "Spot Secured!" });
});

// Admin action: delete all orders
app.post("/api/reset", async (_req, res) => {
  await OrderModel.deleteMany({});
  res.json({ success: true, message: "System Reset Successful" });
});

// ERROR HANDLER (registered last, has four parameters)
const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  // express.json() could not parse the request body
  if (err.type === "entity.parse.failed") {
    res.status(400).json({
      success: false,
      message: "Malformed JSON in request body",
    });
    return;
  }

  console.error("❌ UNHANDLED ERROR:", err);
  res.status(500).json({ success: false, message: "Internal Server Error" });
};

app.use(errorHandler);

// SERVER START: connect to the database first, then accept requests
async function start() {
  if (!MONGO_URI) throw new Error("MONGO_URI is missing from .env");

  await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  console.log("✅ DB STATUS: Connected Successfully");

  // Build the unique email index now; startup fails if MongoDB cannot build it
  await OrderModel.init();

  // 127.0.0.1 matches the proxy target in the client's vite.config.ts
  app.listen(PORT, "127.0.0.1", () => {
    console.log(`🚀 BACKEND ACTIVE: http://127.0.0.1:${PORT}`);
  });
}

start().catch((err: Error) => {
  console.error("❌ STARTUP FAILED:", err.message);
  process.exit(1);
});
