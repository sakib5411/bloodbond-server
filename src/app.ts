// Load the Express `Request.user` type augmentation.
import "./types/express.js";
import { toNodeHandler } from "better-auth/node";
import cors from "cors";
import express, { type Express } from "express";
import { connectToDatabase } from "./config/db.js";
import { env } from "./config/env.js";
import { ensureIndexes } from "./db/collections.js";
import { getAuth } from "./lib/auth.js";
import { errorHandler, HttpError, notFoundHandler } from "./middleware/error.js";
import { dashboardRouter } from "./routes/dashboard.routes.js";
import { donationsRouter } from "./routes/donations.routes.js";
import { fundsRouter, stripeWebhookHandler } from "./routes/funds.routes.js";
import { healthRouter } from "./routes/health.routes.js";
import { chatRouter } from "./routes/chat.routes.js";
import { contactRouter, searchRouter } from "./routes/misc.routes.js";
import { uploadsRouter } from "./routes/uploads.routes.js";
import { usersRouter } from "./routes/users.routes.js";

let ready: Promise<void> | null = null;

/** Connects MongoDB once per process before any route touches a collection. */
function ensureReady(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      await connectToDatabase();
      await ensureIndexes();
    })().catch((error: unknown) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}

export function createApp(): Express {
  const app = express();

  app.use(
    cors({
      // CLIENT_URL accepts a comma-separated list of allowed origins.
      origin: env.clientUrls.length ? env.clientUrls : true,
      credentials: true,
    })
  );

  // Root route keeps uptime checks and link previews happy (no 404 on landing).
  app.use((req, res, next) => {
    if (req.path === "/" || req.path === "/api" || req.path === "") {
      return res.json({
        success: true,
        message: "🩸 BloodBond API is running successfully!",
        health: "/api/health",
        docs: "REST API for the BloodBond blood donation platform",
      });
    }
    next();
  });

  // Health must be reachable even when env or MongoDB is misconfigured, so it
  // can report the exact problem instead of Vercel's generic 500.
  app.use("/api/health", healthRouter);

  app.use(async (_req, _res, next) => {
    try {
      await ensureReady();
      next();
    } catch {
      next(new HttpError(503, "Database is unavailable. Check MONGODB_URI and MongoDB Atlas network access."));
    }
  });

  // BetterAuth needs the raw request body, so mount before express.json().
  app.all("/api/auth/*splat", (req, res) => toNodeHandler(getAuth())(req, res));

  // Stripe verifies its signature against the untouched raw body.
  app.post("/api/funds/webhook", express.raw({ type: "application/json" }), stripeWebhookHandler);

  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: true }));

  app.use("/api/chat", chatRouter);
  app.use("/api/search", searchRouter);
  app.use("/api/contact", contactRouter);
  app.use("/api/uploads", uploadsRouter);
  app.use("/api/donations", donationsRouter);
  app.use("/api/users", usersRouter);
  app.use("/api/dashboard", dashboardRouter);
  app.use("/api/funds", fundsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
