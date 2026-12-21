import { Router } from "express";
import type { Document } from "mongodb";
import { donationsCollection, fundsCollection, usersCollection } from "../db/collections.js";
import { verifyToken } from "../middleware/auth.js";
import { DONATION_STATUSES, type DonationStatus } from "../types/models.js";
import { serializeDonation } from "../utils/serialize.js";

export const dashboardRouter = Router();

interface MonthPoint {
  month: string;
  value: number;
}

async function monthly(
  collection: "donations" | "funds",
  sumField?: string,
  match?: Document
): Promise<MonthPoint[]> {
  const target = collection === "donations" ? donationsCollection() : fundsCollection();
  const pipeline: Document[] = [
    ...(match ? [{ $match: match }] : []),
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
        value: { $sum: sumField ? `$${sumField}` : 1 },
      },
    },
    { $sort: { _id: 1 } },
    { $limit: 12 },
  ];
  const rows = await target.aggregate<{ _id: string; value: number }>(pipeline).toArray();
  return rows.map((row) => ({ month: row._id, value: row.value }));
}

/** Powers the welcome banner, stat cards, recent table and charts for every role. */
dashboardRouter.get("/stats", verifyToken, async (req, res) => {
  const { email, name, role } = req.user!;
  const own = role === "donor";
  const requestFilter = own ? { requesterEmail: email } : {};

  const [currentUser, totalUsers, totalDonors, totalRequests, fundTotals, statusCounts, recentDocs, requestsByMonth, fundsByMonth] =
    await Promise.all([
      usersCollection().findOne({ email }, { projection: { name: 1 } }),
      usersCollection().countDocuments({}),
      usersCollection().countDocuments({ role: "donor" }),
      donationsCollection().countDocuments(requestFilter),
      fundsCollection()
        .aggregate<{ _id: null; total: number }>([
          { $match: { paymentStatus: "paid" } },
          { $group: { _id: null, total: { $sum: "$amount" } } },
        ])
        .toArray(),
      Promise.all(
        DONATION_STATUSES.map(async (status) => ({
          status,
          count: await donationsCollection().countDocuments({ ...requestFilter, status }),
        }))
      ),
      donationsCollection()
        .find(requestFilter)
        .sort({ createdAt: -1 })
        .limit(3)
        .toArray(),
      monthly("donations", undefined, own ? { requesterEmail: email } : undefined),
      monthly("funds", "amount", { paymentStatus: "paid" }),
    ]);

  const statusBreakdown = Object.fromEntries(
    statusCounts.map(({ status, count }) => [status, count])
  ) as Record<DonationStatus, number>;

  res.json({
    success: true,
    data: {
      welcomeName: currentUser?.name ?? name,
      role,
      totalUsers,
      totalDonors,
      totalFunding: fundTotals[0]?.total ?? 0,
      totalRequests,
      statusBreakdown,
      recent: recentDocs.map(serializeDonation),
      monthlyRequests: requestsByMonth,
      monthlyFunding: fundsByMonth,
    },
  });
});

