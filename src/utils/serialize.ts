import type { DonationDoc, FundDoc, UserDoc } from "../types/models.js";

/** Mongo documents never leave the API with their raw `_id` or Date objects. */
export function serializeDonation(doc: DonationDoc) {
  const { _id, ...rest } = doc;
  return {
    id: _id.toHexString(),
    ...rest,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function serializeUser(doc: UserDoc) {
  const { _id, ...rest } = doc;
  return {
    id: _id.toHexString(),
    ...rest,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

export function serializeFund(doc: FundDoc) {
  const { _id, ...rest } = doc;
  return {
    id: _id.toHexString(),
    ...rest,
    paidAt: doc.paidAt.toISOString(),
    createdAt: doc.createdAt.toISOString(),
  };
}
