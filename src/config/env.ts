import dotenv from "dotenv";

// Platform/test variables must win over the local .env file. With
// override:true, inherited values (e.g. a test's in-memory MongoDB URI or
// deployment secrets) are silently replaced by whatever sits in .env.
dotenv.config({ override: false });

/** Treat sample/placeholder keys as "not configured" so we never make a doomed request. */
function readOptionalKey(name: string): string {
  const raw = process.env[name]?.trim() ?? "";
  return !raw || /^(your|placeholder|changeme|<)/i.test(raw) ? "" : raw;
}

function readNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (Number.isNaN(parsed)) throw new Error(`Environment variable ${name} must be a number`);
  return parsed;
}

/**
 * Single source of truth for environment variables.
 * Secrets are NEVER hardcoded here — see .env.example for the full list.
 */
const defaultClientUrls = ["http://localhost:3000", "http://localhost:5173"];
const configuredUrls = (process.env.CLIENT_URL ?? "")
  .split(",")
  .map((value) => value.trim().replace(/\/$/, ""))
  .filter(Boolean);
const clientUrls = configuredUrls.length ? configuredUrls : defaultClientUrls;

const isProduction = process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);
const betterAuthSecret = process.env.BETTER_AUTH_SECRET || "";

if (isProduction && !betterAuthSecret) {
  throw new Error("BETTER_AUTH_SECRET must be set in production");
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  isProduction,
  port: readNumber("PORT", 5000),
  mongoUri: process.env.MONGODB_URI || "",
  dbName: process.env.DB_NAME || "bloodbond",
  clientUrl: clientUrls[0] ?? "http://localhost:3000",
  clientUrls,
  betterAuthSecret: betterAuthSecret || "local-development-secret-change-me-1234567890",
  betterAuthUrl:
    process.env.BETTER_AUTH_URL ||
    (process.env.VERCEL
      ? `https://${process.env.VERCEL_URL}`
      : `http://localhost:${readNumber("PORT", 5000)}`),
  imgbbApiKey: process.env.IMGBB_API_KEY || "",
  stripeSecretKey: process.env.STRIPE_SECRET_KEY || "",
  stripeWebhookSecret: readOptionalKey("STRIPE_WEBHOOK_SECRET"),
  sslcommerzStoreId: readOptionalKey("SSLCOMMERZ_STORE_ID"),
  sslcommerzStorePassword: readOptionalKey("SSLCOMMERZ_STORE_PASSWORD"),
  sslcommerzSandbox: (process.env.SSLCOMMERZ_SANDBOX ?? "true").toLowerCase() !== "false",
  geminiApiKey: readOptionalKey("GEMINI_API_KEY"),
} as const;
