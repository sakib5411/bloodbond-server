import type { Collection, IndexDescription } from "mongodb";
import { getDb } from "../config/db.js";
import type { ContactDoc, DonationDoc, FundDoc, SslPaymentSessionDoc, UserDoc } from "../types/models.js";

/** BetterAuth owns `users` (and sessions/accounts/verifications) via its MongoDB adapter. */
export const usersCollection = (): Collection<UserDoc> => getDb().collection<UserDoc>("users");
export const donationsCollection = (): Collection<DonationDoc> =>
  getDb().collection<DonationDoc>("donations");
export const fundsCollection = (): Collection<FundDoc> => getDb().collection<FundDoc>("funds");
export const sslSessionsCollection = (): Collection<SslPaymentSessionDoc> =>
  getDb().collection<SslPaymentSessionDoc>("ssl_payment_sessions");
export const contactsCollection = (): Collection<ContactDoc> =>
  getDb().collection<ContactDoc>("contacts");

const indexes: Array<{ collection: string; specs: IndexDescription[] }> = [
  {
    collection: "donations",
    specs: [
      { key: { requesterEmail: 1, createdAt: -1 } },
      { key: { status: 1, createdAt: -1 } },
      { key: { createdAt: -1 } },
    ],
  },
  {
    collection: "funds",
    specs: [
      { key: { stripeSessionId: 1 }, unique: true, sparse: true },
      { key: { sslTranId: 1 }, unique: true, sparse: true },
      { key: { createdAt: -1 } },
    ],
  },
  {
    collection: "ssl_payment_sessions",
    specs: [
      { key: { tranId: 1 }, unique: true },
      { key: { createdAt: -1 } },
    ],
  },
  { collection: "contacts", specs: [{ key: { createdAt: -1 } }] },
];

/** Called once, after the database connection is ready. */
export async function ensureIndexes(): Promise<void> {
  await Promise.all(
    indexes.map(({ collection, specs }) => getDb().collection(collection).createIndexes(specs))
  );
}
