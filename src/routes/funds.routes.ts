import { Router, type Request, type Response } from "express";
import { ObjectId } from "mongodb";
import type Stripe from "stripe";
import { env } from "../config/env.js";
import { fundsCollection } from "../db/collections.js";
import { requireStripe } from "../lib/stripe.js";
import { verifyToken } from "../middleware/auth.js";
import { HttpError } from "../middleware/error.js";
import { queryInt, validateBody } from "../middleware/validate.js";
import type { FundDoc } from "../types/models.js";
import { serializeFund } from "../utils/serialize.js";
import { fundCheckoutSchema } from "../validators/misc.schema.js";

export const fundsRouter = Router();

async function recordPaidSession(session: Stripe.Checkout.Session): Promise<void> {
  if (session.payment_status !== "paid") return;

  const sessionId = session.id;
  if (await fundsCollection().findOne({ stripeSessionId: sessionId })) return;

  const now = new Date();
  const fund: FundDoc = {
    _id: new ObjectId(),
    userName: String(session.metadata?.userName ?? "Anonymous donor"),
    userEmail: String(session.metadata?.userEmail ?? ""),
    amount: (session.amount_total ?? 0) / 100,
    currency: (session.currency ?? "bdt").toUpperCase(),
    transactionId: String(session.payment_intent ?? sessionId),
    stripeSessionId: sessionId,
    paymentStatus: "paid",
    paidAt: now,
    createdAt: now,
  };
  await fundsCollection().insertOne(fund);
}

/** Every signed-in user can see the community funding ledger. */
fundsRouter.get("/", verifyToken, async (req, res) => {
  const page = queryInt(req.query.page, 1);
  const limit = queryInt(req.query.limit, 10, 1, 50);
  const [docs, total] = await Promise.all([
    fundsCollection()
      .find()
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    fundsCollection().countDocuments(),
  ]);
  res.json({
    success: true,
    data: docs.map(serializeFund),
    meta: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
  });
});

/** Creates a Stripe Checkout session for a funding amount (in BDT). */
fundsRouter.post(
  "/checkout",
  verifyToken,
  validateBody(fundCheckoutSchema),
  async (req, res) => {
    const stripe = requireStripe();
    const amount = req.body.amount as number;

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: "bdt",
            product_data: { name: "BloodBond Community Fund" },
            unit_amount: amount * 100,
          },
          quantity: 1,
        },
      ],
      customer_email: req.user!.email,
      client_reference_id: req.user!.email,
      metadata: { userName: req.user!.name, userEmail: req.user!.email },
      success_url: `${env.clientUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${env.clientUrl}/payment/cancel`,
    });

    res.json({ success: true, data: { url: session.url, sessionId: session.id } });
  }
);

/** Called by the success page to persist the payment (webhook is the source of truth too). */
fundsRouter.get("/confirm", verifyToken, async (req, res) => {
  const sessionId = typeof req.query.session_id === "string" ? req.query.session_id : "";
  if (!sessionId) throw new HttpError(400, "Missing session_id");

  const stripe = requireStripe();
  const session = await stripe.checkout.sessions.retrieve(sessionId);
  if (session.payment_status !== "paid") {
    throw new HttpError(400, "Payment has not been completed yet");
  }
  await recordPaidSession(session);

  const fund = await fundsCollection().findOne({ stripeSessionId: sessionId });
  res.json({ success: true, data: fund ? serializeFund(fund) : null });
});

/** Stripe webhook — mounted with express.raw() before express.json() in app.ts. */
export async function stripeWebhookHandler(req: Request, res: Response): Promise<void> {
  const stripe = requireStripe();
  const signature = req.headers["stripe-signature"];
  if (!env.stripeWebhookSecret || typeof signature !== "string") {
    throw new HttpError(400, "Missing Stripe webhook secret or signature");
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(
      req.body as Buffer,
      signature,
      env.stripeWebhookSecret
    );
  } catch {
    throw new HttpError(400, "Invalid Stripe webhook signature");
  }

  if (event.type === "checkout.session.completed") {
    await recordPaidSession(event.data.object as Stripe.Checkout.Session);
  }
  res.json({ received: true });
}
