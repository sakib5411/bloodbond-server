import { ObjectId } from "mongodb";
import { closeDatabase, connectToDatabase } from "../config/db.js";
import { donationsCollection, fundsCollection, usersCollection } from "../db/collections.js";
import { getAuth } from "../lib/auth.js";
import {
  type BloodGroup,
  type DonationDoc,
  type DonationStatus,
  type FundDoc,
  type UserRole,
} from "../types/models.js";

const DEMO_PASSWORD = "Admin@12345";
const people: Array<{
  name: string;
  email: string;
  role: UserRole;
  bloodGroup: BloodGroup;
  district: string;
  upazila: string;
}> = [
  { name: "Dr. Ayesha Rahman", email: "admin@bloodbond.test", role: "admin", bloodGroup: "O+", district: "Dhaka", upazila: "Dhanmondi" },
  { name: "Tanvir Hasan", email: "volunteer@bloodbond.test", role: "volunteer", bloodGroup: "B+", district: "Dhaka", upazila: "Mirpur" },
  { name: "Sakib Hossen", email: "donor@bloodbond.test", role: "donor", bloodGroup: "A+", district: "Dhaka", upazila: "Uttara" },
  { name: "Nusrat Jahan", email: "nusrat@bloodbond.test", role: "donor", bloodGroup: "O-", district: "Chattogram", upazila: "Kotwali" },
  { name: "Mehedi Hasan", email: "mehedi@bloodbond.test", role: "donor", bloodGroup: "AB+", district: "Sylhet", upazila: "Sylhet Sadar" },
];

const dateAfter = (days: number): string => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
};

async function main(): Promise<void> {
  await connectToDatabase();
  const auth = getAuth();
  const emails = people.map((person) => person.email);

  // Idempotent: remove previous demo records before recreating them.
  await usersCollection().deleteMany({ email: { $in: emails } });
  await donationsCollection().deleteMany({ requesterEmail: { $in: emails } });
  await fundsCollection().deleteMany({ userEmail: { $in: emails } });

  for (const person of people) {
    const result = await auth.api.signUp.email({
      name: person.name,
      email: person.email,
      password: DEMO_PASSWORD,
      bloodGroup: person.bloodGroup,
      district: person.district,
      upazila: person.upazila,
    });
    if ("error" in result && result.error) {
      throw new Error(`Could not create ${person.email}: ${result.error.message ?? "unknown error"}`);
    }
    await usersCollection().updateOne(
      { email: person.email },
      { $set: { role: person.role, status: "active" } }
    );
  }

  const donor = people[2];
  const statuses: DonationStatus[] = ["pending", "inprogress", "done", "canceled", "pending"];
  const donations: DonationDoc[] = statuses.map((status, index) => {
    const now = new Date(Date.now() - index * 86_400_000);
    return {
      _id: new ObjectId(),
      requesterName: donor.name,
      requesterEmail: donor.email,
      recipientName: ["Karim Sheikh", "Jahanara Begum", "Rahim Uddin", "Sumaiya Akter", "Liton Das"][index],
      recipientDistrict: index % 2 === 0 ? "Dhaka" : "Chattogram",
      recipientUpazila: index % 2 === 0 ? "Mohammadpur" : "Kotwali",
      hospitalName: ["Dhaka Medical College Hospital", "Chittagong Medical College Hospital"][index % 2],
      fullAddress: index % 2 === 0 ? "Zahir Raihan Rd, Dhaka" : "Provincial Hospital Rd, Chattogram",
      bloodGroup: (["O+", "A+", "B-", "AB+", "O-"] as BloodGroup[])[index],
      donationDate: dateAfter(index + 1),
      donationTime: ["09:30", "11:00", "15:00", "17:30", "10:15"][index],
      requestMessage: "Urgently needed for a family member's surgery. Please help if you can.",
      status,
      donorName: status === "inprogress" || status === "done" ? "Mehedi Hasan" : null,
      donorEmail: status === "inprogress" || status === "done" ? "mehedi@bloodbond.test" : null,
      createdAt: now,
      updatedAt: now,
    };
  });
  await donationsCollection().insertMany(donations);

  const funds: FundDoc[] = [2500, 1000, 5000].map((amount, index) => {
    const date = new Date(Date.now() - index * 172_800_000);
    return {
      _id: new ObjectId(),
      userName: people[index + 2].name,
      userEmail: people[index + 2].email,
      amount,
      currency: "BDT",
      transactionId: `SEED-TXN-${index + 1}`,
      stripeSessionId: `seed_session_${index + 1}`,
      paymentStatus: "paid",
      paidAt: date,
      createdAt: date,
    };
  });
  await fundsCollection().insertMany(funds);

  console.log(`✅ Seeded ${people.length} users, ${donations.length} requests and ${funds.length} funds.`);
  console.log(`👤 Admin: admin@bloodbond.test / ${DEMO_PASSWORD}`);
  await closeDatabase();
}

main().catch(async (error) => {
  console.error("❌ Seed failed:", error);
  await closeDatabase();
  process.exit(1);
});
