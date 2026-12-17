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

/** Public listing must not expose requester identity or the full address. */
export function serializePublicDonation(doc: DonationDoc) {
  return {
    id: doc._id.toHexString(),
    recipientName: doc.recipientName,
    recipientDistrict: doc.recipientDistrict,
    recipientUpazila: doc.recipientUpazila,
    bloodGroup: doc.bloodGroup,
    donationDate: doc.donationDate,
    donationTime: doc.donationTime,
    status: doc.status,
    createdAt: doc.createdAt.toISOString(),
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
