import Stripe from "stripe";
import { env } from "../config/env.js";
import { HttpError } from "../middleware/error.js";

let instance: Stripe | null = null;

/** Null when no key is configured — callers return a clear 503 instead of crashing. */
export function getStripe(): Stripe | null {
  if (!env.stripeSecretKey) return null;
  if (!instance) {
    instance = new Stripe(env.stripeSecretKey);
  }
  return instance;
}

export function requireStripe(): Stripe {
  const stripe = getStripe();
  if (!stripe) {
    throw new HttpError(503, "Payments are not configured yet. Add STRIPE_SECRET_KEY to the server.");
  }
  return stripe;
}
