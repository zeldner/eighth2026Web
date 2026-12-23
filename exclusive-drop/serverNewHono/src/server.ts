/**
 * Project: Exclusive Drop API
 * Developer: Ilya Zeldner
 * Stack: Hono + Mongoose + Zod + Pino (Node.js)
 */

import { serve } from "@hono/node-server";
import { getConnInfo } from "@hono/node-server/conninfo";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { secureHeaders } from "hono/secure-headers";
import { zValidator } from "@hono/zod-validator";
import mongoose, { Schema } from "mongoose";
import dotenv from "dotenv";
import pino from "pino";
import { z } from "zod";

dotenv.config({ quiet: true }); // Load .env without printing tips

// CONFIGURATION
const PORT = Number(process.env.PORT) || 5000;
const MONGO_URI = process.env.MONGO_URI;
const MAX_SPOTS = 5;

// LOGGER (PINO): writes to the terminal and to server.log
const systemLog = pino({
  transport: {
    targets: [
      { target: "pino-pretty", options: { colorize: true } },
      { target: "pino/file", options: { destination: "./server.log" } },
    ],
  },
});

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
const app = new Hono();

app.use(secureHeaders()); // Security headers
app.use(cors());

// Request logging: one log line per request, written after the response is ready
app.use(async (c, next) => {
  const start = Date.now();
  await next();

  systemLog.info(
    {
      method: c.req.method,
      url: c.req.url,
      status: c.res.status,
      duration: `${Date.now() - start}ms`,
      clientIp: getConnInfo(c).remote.address ?? "unknown",
      userAgent: c.req.header("user-agent") ?? "unknown",
    },
    "HTTP Request",
  );
});

// API responses must always be fresh, never cached by the browser
app.use(async (c, next) => {
  await next();
  c.header("Cache-Control", "no-store");
});

// API ROUTES
// Hono forwards any error thrown in a handler to app.onError() at the
// bottom of this file, so the routes need no try/catch.

// Get the current campaign status
app.get("/api/status", async (c) => {
  const count = await OrderModel.countDocuments();
  return c.json({
    remaining: Math.max(0, MAX_SPOTS - count),
    soldOut: count >= MAX_SPOTS,
  });
});

// Admin view: get all orders, newest first
app.get("/api/orders", async (c) => {
  const orders = await OrderModel.find().sort({ createdAt: -1 });
  return c.json(orders);
});

// Main action: claim a spot
app.post(
  "/api/buy",
  // The validator runs before the handler and answers invalid input itself
  zValidator("json", BuySchema, (result, c) => {
    if (!result.success) {
      const message =
        result.error.issues[0]?.message ?? "Invalid input provided";
      return c.json({ success: false, message }, 400);
    }
  }),
  async (c) => {
    const { email } = c.req.valid("json");

    const count = await OrderModel.countDocuments();
    if (count >= MAX_SPOTS) {
      systemLog.warn({ event: "SOLD_OUT_ATTEMPT", email }, "Sold out");
      return c.json({ success: false, message: "Campaign Sold Out!" }, 409);
    }

    try {
      await OrderModel.create({ email });
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        systemLog.warn({ event: "DUPLICATE_EMAIL", email }, "Email exists");
        return c.json(
          { success: false, message: "This email is already registered!" },
          409,
        );
      }
      throw err; // Anything else goes to app.onError()
    }

    systemLog.info({ event: "PURCHASE", email }, "New spot claimed");
    return c.json({ success: true, message: "Spot Secured!" }, 201);
  },
);

// Admin action: delete all orders
app.post("/api/reset", async (c) => {
  await OrderModel.deleteMany({});
  systemLog.warn({ event: "SYSTEM_RESET" }, "System was reset by admin");
  return c.json({ success: true, message: "System Reset Successful" });
});

// ERROR HANDLER
app.onError((err, c) => {
  // Errors that Hono raises itself, for example a malformed JSON body (400)
  if (err instanceof HTTPException) {
    return c.json({ success: false, message: err.message }, err.status);
  }

  systemLog.error({ err }, "Unhandled error");
  return c.json({ success: false, message: "Internal Server Error" }, 500);
});

// SERVER START: connect to the database first, then accept requests
async function start() {
  if (!MONGO_URI) throw new Error("MONGO_URI is missing from .env");

  await mongoose.connect(MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  systemLog.info("DB STATUS: Connected Successfully");

  // Build the unique email index now; startup fails if MongoDB cannot build it
  await OrderModel.init();

  // 127.0.0.1 matches the proxy target in the client's vite.config.ts
  serve({ fetch: app.fetch, port: PORT, hostname: "127.0.0.1" }, (info) => {
    systemLog.info(`BACKEND ACTIVE: http://${info.address}:${info.port}`);
  });
}

start().catch((err: Error) => {
  systemLog.fatal(`STARTUP FAILED: ${err.message}`);
  process.exitCode = 1;
});
