import type { ObjectId } from "mongodb";

export const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;
export type BloodGroup = (typeof BLOOD_GROUPS)[number];

export const USER_ROLES = ["donor", "volunteer", "admin"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const USER_STATUSES = ["active", "blocked"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const DONATION_STATUSES = ["pending", "inprogress", "done", "canceled"] as const;
export type DonationStatus = (typeof DONATION_STATUSES)[number];

/** Document stored in the BetterAuth-managed `users` collection. */
export interface UserDoc {
  _id: ObjectId;
  name: string;
  email: string;
  emailVerified: boolean;
  image?: string | null;
  bloodGroup: BloodGroup;
  district: string;
  upazila: string;
  role: UserRole;
  status: UserStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface DonationDoc {
  _id: ObjectId;
  requesterName: string;
  requesterEmail: string;
  recipientName: string;
  recipientDistrict: string;
  recipientUpazila: string;
  hospitalName: string;
  fullAddress: string;
  bloodGroup: BloodGroup;
  donationDate: string; // YYYY-MM-DD
  donationTime: string; // HH:mm
  requestMessage: string;
  status: DonationStatus;
  donorName: string | null;
  donorEmail: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface FundDoc {
  _id: ObjectId;
  userName: string;
  userEmail: string;
  amount: number;
  currency: string;
  transactionId: string;
  gateway?: "stripe" | "sslcommerz";
  stripeSessionId?: string;
  sslTranId?: string;
  paymentStatus: "paid";
  paidAt: Date;
  createdAt: Date;
}

/** A pending SSLCommerz transaction, settled by IPN or the success page. */
export interface SslPaymentSessionDoc {
  _id: ObjectId;
  tranId: string;
  amount: number;
  userName: string;
  userEmail: string;
  status: "pending" | "paid" | "failed" | "canceled";
  valId?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ContactDoc {
  _id: ObjectId;
  name: string;
  email: string;
  message: string;
  createdAt: Date;
}

export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}
