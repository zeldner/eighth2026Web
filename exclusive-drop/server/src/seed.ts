/**
 * Seeds the "orders" collection with sample data.
 *
 *   npm run seed              3 orders (2 spots left)
 *   npm run seed -- 5         5 orders (sold out)
 *   npm run seed -- 3 --force required when MONGO_URI is not a local database
 *
 * WARNING: all existing orders are deleted first.
 */

import mongoose, { Schema } from "mongoose";
import dotenv from "dotenv";

dotenv.config({ quiet: true }); // Load .env without printing tips

const SAMPLE_EMAILS = [
  "maya.cohen@example.com",
  "daniel.levi@example.com",
  "sofia.martin@example.com",
  "adam.haddad@example.com",
  "emma.wilson@example.com",
];

// Same fields as the Order model in index.ts (importing it would start the server).
const Order = mongoose.model(
  "Order",
  new Schema({
    email: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
  })
);

async function seed() {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const count = Number(args.find((arg) => arg !== "--force") ?? 3);

  if (!Number.isInteger(count) || count < 0 || count > SAMPLE_EMAILS.length) {
    throw new Error(`Order count must be between 0 and ${SAMPLE_EMAILS.length}.`);
  }

  const uri = process.env.MONGO_URI;
  if (!uri) throw new Error("MONGO_URI is missing from .env!");

  const isLocal = /^mongodb:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(uri);
  if (!isLocal && !force) {
    throw new Error(
      "MONGO_URI is not a local database. Seeding deletes all orders; add --force to continue."
    );
  }

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
  await Order.deleteMany({});

  // Space the orders 7 minutes apart so that sorting by date is visible.
  const now = Date.now();
  await Order.insertMany(
    SAMPLE_EMAILS.slice(0, count).map((email, i) => ({
      email,
      createdAt: new Date(now - (count - i) * 7 * 60 * 1000),
    }))
  );

  console.log(`✅ Seeded ${count} orders into "${mongoose.connection.name}.orders"`);
}

seed()
  .catch((err: Error) => {
    console.error("❌ SEED FAILED:", err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
