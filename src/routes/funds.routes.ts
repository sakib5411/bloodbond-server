import { Router, type Request, type Response } from "express";
import { ObjectId } from "mongodb";
import type Stripe from "stripe";
import { env } from "../config/env.js";
import { fundsCollection, sslSessionsCollection } from "../db/collections.js";
import {
  createSslTranId,
  initSslPayment,
  requireSslConfig,
  validateSslTransaction,
} from "../lib/sslcommerz.js";
import { requireStripe } from "../lib/stripe.js";
import { verifyToken } from "../middleware/auth.js";
import { HttpError } from "../middleware/error.js";
import { queryInt, validateBody } from "../middleware/validate.js";
import type { FundDoc, SslPaymentSessionDoc } from "../types/models.js";
import { serializeFund } from "../utils/serialize.js";
import { fundCheckoutSchema } from "../validators/misc.schema.js";

export const fundsRouter = Router();

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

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
    gateway: "stripe",
    stripeSessionId: sessionId,
    paymentStatus: "paid",
    paidAt: now,
    createdAt: now,
  };
  await fundsCollection().insertOne(fund);
}

/**
 * Credits a fund ONLY after SSLCommerz itself confirms the transaction.
 * Neither the IPN body nor the browser success URL is ever trusted as proof.
 */
async function settleSslPayment(
  session: SslPaymentSessionDoc,
  valId: string,
  bankTranId: string
): Promise<void> {
  if (session.status === "paid") return;
  if (!valId) {
    throw new HttpError(400, "Missing SSLCommerz validation reference");
  }

  const check = await validateSslTransaction(valId);
  if (
    !check ||
    !["VALID", "VALIDATED"].includes(check.status) ||
    Math.abs(check.amount - session.amount) > 0.01 ||
    check.currency !== "BDT" ||
    (check.storeId && check.storeId !== env.sslcommerzStoreId) ||
    (check.tranId && check.tranId !== session.tranId)
  ) {
    throw new HttpError(400, "SSLCommerz could not validate this payment.");
  }

  const now = new Date();
  const fund: FundDoc = {
    _id: new ObjectId(),
    userName: session.userName,
    userEmail: session.userEmail,
    amount: session.amount,
    currency: "BDT",
    transactionId: valId || bankTranId || session.tranId,
    gateway: "sslcommerz",
    sslTranId: session.tranId,
    paymentStatus: "paid",
    paidAt: now,
    createdAt: now,
  };
  try {
    await fundsCollection().insertOne(fund);
  } catch (error) {
    // Two concurrent notifications for the same transaction are harmless.
    if ((error as { code?: number }).code !== 11000) throw error;
  }
  await sslSessionsCollection().updateOne(
    { _id: session._id },
    { $set: { status: "paid", valId, updatedAt: now } }
  );
}

/** Every signed-in user can see the community funding ledger. */
fundsRouter.get("/", verifyToken, async (req, res) => {
  const page = queryInt(req.query.page, 1);
  const limit = queryInt(req.query.limit, 10, 1, 50);
  const paid = { paymentStatus: "paid" as const };
  const [docs, total, totals] = await Promise.all([
    fundsCollection()
      .find(paid)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    fundsCollection().countDocuments(paid),
    fundsCollection()
      .aggregate<{ _id: null; total: number }>([
        { $match: paid },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ])
      .toArray(),
  ]);
  res.json({
    success: true,
    data: docs.map(serializeFund),
    meta: {
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      totalAmount: totals[0]?.total ?? 0,
    },
  });
});

/** Starts a hosted checkout: SSLCommerz by default, Stripe as an alternative. */
fundsRouter.post(
  "/checkout",
  verifyToken,
  validateBody(fundCheckoutSchema),
  async (req, res) => {
    const amount = req.body.amount as number;
    const gateway = (req.body.gateway ?? "sslcommerz") as "sslcommerz" | "stripe";
    const apiBase = env.betterAuthUrl.replace(/\/$/, "");

    if (gateway === "sslcommerz") {
      requireSslConfig();
      const now = new Date();
      const tranId = createSslTranId();
      await sslSessionsCollection().insertOne({
        _id: new ObjectId(),
        tranId,
        amount,
        userName: req.user!.name,
        userEmail: req.user!.email,
        status: "pending",
        createdAt: now,
        updatedAt: now,
      });

      try {
        const result = await initSslPayment({
          tranId,
          amount,
          userName: req.user!.name,
          userEmail: req.user!.email,
          successUrl: `${apiBase}/api/funds/ssl/success`,
          failUrl: `${apiBase}/api/funds/ssl/fail`,
          cancelUrl: `${apiBase}/api/funds/ssl/cancel`,
          ipnUrl: `${apiBase}/api/funds/ssl/ipn`,
        });
        res.json({
          success: true,
          data: { url: result.gatewayUrl, sessionId: result.sessionKey, tranId: result.tranId, gateway },
        });
      } catch (error) {
        await sslSessionsCollection().updateOne(
          { tranId },
          { $set: { status: "failed", updatedAt: new Date() } }
        );
        throw error;
      }
      return;
    }

    const stripe = requireStripe();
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

    res.json({
      success: true,
      data: { url: session.url, sessionId: session.id, gateway },
    });
  }
);

/** Browser redirects from SSLCommerz arrive as POST; send them to the client pages. */
function sslRedirect(outcome: "success" | "fail" | "cancel") {
  return (req: Request, res: Response): void => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const tranId = str(body.tran_id ?? req.query.tran_id);
    const valId = str(body.val_id ?? req.query.val_id);
    const target =
      outcome === "success"
        ? `${env.clientUrl}/payment/success?tran_id=${encodeURIComponent(tranId)}&val_id=${encodeURIComponent(valId)}`
        : `${env.clientUrl}/payment/cancel?reason=${outcome}`;
    res.redirect(302, target);
  };
}

fundsRouter.all("/ssl/success", sslRedirect("success"));
fundsRouter.all("/ssl/fail", sslRedirect("fail"));
fundsRouter.all("/ssl/cancel", sslRedirect("cancel"));

/** Server-to-server IPN: the authoritative signal that a payment succeeded. */
fundsRouter.post("/ssl/ipn", async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const tranId = str(body.tran_id);
  const status = str(body.status).toUpperCase();
  const session = tranId ? await sslSessionsCollection().findOne({ tranId }) : null;
  if (!session) {
    res.json({ received: true, note: "Unknown transaction" });
    return;
  }

  try {
    if (["VALID", "SUCCESS"].includes(status)) {
      await settleSslPayment(session, str(body.val_id), str(body.bank_tran_id));
    } else if (["FAILED", "FAIL", "CANCELLED", "CANCELED"].includes(status)) {
      await sslSessionsCollection().updateOne(
        { _id: session._id },
        { $set: { status: "failed", updatedAt: new Date() } }
      );
    }
  } catch (error) {
    // Always acknowledge so SSLCommerz stops retrying. A rejected validation
    // is an expected outcome; only log genuinely unexpected failures.
    if (!(error instanceof HttpError)) console.error("SSLCommerz IPN settlement failed:", error);
  }
  res.json({ received: true });
});

/** Fallback used by the success page when the IPN has not landed yet. */
fundsRouter.get("/ssl/confirm", verifyToken, async (req, res) => {
  const tranId = str(req.query.tran_id);
  const valId = str(req.query.val_id);
  if (!tranId) throw new HttpError(400, "Missing tran_id");

  const session = await sslSessionsCollection().findOne({ tranId });
  if (!session) throw new HttpError(404, "Payment session not found");
  if (session.userEmail !== req.user!.email) {
    throw new HttpError(403, "This payment belongs to another user");
  }
  if (session.status === "failed" || session.status === "canceled") {
    throw new HttpError(400, "This payment was not completed");
  }
  if (session.status !== "paid") await settleSslPayment(session, valId, "");

  const fund = await fundsCollection().findOne({ sslTranId: tranId });
  res.json({ success: true, data: fund ? serializeFund(fund) : null });
});

/** Called by the success page to persist a Stripe payment (webhook is the source of truth too). */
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
