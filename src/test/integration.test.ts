import assert from "node:assert/strict";
import { after, test } from "node:test";
import type { AddressInfo } from "node:net";
import { MongoMemoryServer } from "mongodb-memory-server";

// ── Boot a real API against an in-memory MongoDB ────────────────────
const mongod = await MongoMemoryServer.create();
process.env.MONGODB_URI = mongod.getUri();
process.env.DB_NAME = "bloodbond_test";
process.env.BETTER_AUTH_SECRET = "integration-test-secret-0123456789abcdef";
process.env.BETTER_AUTH_URL = "http://localhost:5199";
process.env.CLIENT_URL = "http://localhost:3000";
process.env.NODE_ENV = "test";
process.env.PORT = "5199";

const { createApp } = await import("../app.js");
const { closeDatabase } = await import("../config/db.js");
const { usersCollection } = await import("../db/collections.js");

const app = createApp();
const server = app.listen(5199);
const { port } = server.address() as AddressInfo;
const base = `http://127.0.0.1:${port}`;

after(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closeDatabase();
  await mongod.stop();
});

interface Result {
  status: number;
  body: Record<string, any>;
  headers: Headers;
}

async function call(
  path: string,
  options: { method?: string; token?: string; body?: unknown; cookie?: string; origin?: string } = {}
): Promise<Result> {
  const headers: Record<string, string> = {};
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.cookie) headers.cookie = options.cookie;
  if (options.origin) headers.origin = options.origin;
  if (options.body) headers["content-type"] = "application/json";

  const response = await fetch(`${base}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
    redirect: "manual",
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, any>;
  return { status: response.status, body, headers: response.headers };
}

interface Actor {
  id: string;
  email: string;
  name: string;
  token: string;
  role: string;
}

async function register(name: string, email: string, extra: Record<string, unknown> = {}): Promise<Actor> {
  const result = await call("/api/auth/sign-up/email", {
    method: "POST",
    body: {
      name,
      email,
      password: "secret123",
      bloodGroup: "A+",
      district: "Dhaka",
      upazila: "Uttara",
      ...extra,
    },
  });
  assert.equal(result.status, 200, `signup failed: ${JSON.stringify(result.body)}`);
  // BetterAuth's signup body `token` is a session token; the JWT plugin issues
  // the API bearer token from /api/auth/token using the session cookie.
  const cookie = result.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  const tokenResult = await call("/api/auth/token", { cookie });
  const token = tokenResult.body.token as string | undefined;
  assert.ok(token, "a JWT token should be issued");
  return {
    id: result.body.user.id,
    email,
    name,
    token: token!,
    role: result.body.user.role,
  };
}

const requestBody = {
  recipientName: "Karim Sheikh",
  recipientDistrict: "Dhaka",
  recipientUpazila: "Mohammadpur",
  hospitalName: "Dhaka Medical College Hospital",
  fullAddress: "Zahir Raihan Rd, Dhaka",
  bloodGroup: "O+",
  donationDate: "2026-12-25",
  donationTime: "10:30",
  requestMessage: "Urgently needed for my father's surgery tomorrow.",
};

let donor: Actor;
let helper: Actor;
let admin: Actor;
let volunteer: Actor;
let blockedUser: Actor;
let requestId: string;

// ── 1. Health & root ────────────────────────────────────────────────
test("root and health endpoints respond successfully", async () => {
  const root = await call("/");
  assert.equal(root.status, 200);
  assert.equal(root.body.success, true);

  const health = await call("/api/health");
  assert.equal(health.status, 200);
  assert.equal(health.body.success, true);
  assert.ok(health.body.uptime >= 0);
});

// ── 2. Registration ────────────────────────────────────────────────
test("registration defaults to donor/active and ignores a self-requested admin role", async () => {
  donor = await register("Sakib Hossen", "donor@test.com", { role: "admin" });
  assert.equal(donor.role, "donor");

  const stored = await usersCollection().findOne({ email: donor.email });
  assert.equal(stored?.status, "active");
  assert.equal(stored?.role, "donor");
  assert.equal(stored?.bloodGroup, "A+");
  assert.equal(stored?.district, "Dhaka");
  assert.equal(stored?.upazila, "Uttara");
});

// ── 3. Auth protection ─────────────────────────────────────────────
test("private endpoints reject requests without a JWT", async () => {
  const result = await call("/api/users/me");
  assert.equal(result.status, 401);
  assert.equal(result.body.success, false);
});

// ── 4. Donation creation ───────────────────────────────────────────
test("an active donor can create a request with default pending status", async () => {
  const result = await call("/api/donations", { method: "POST", token: donor.token, body: requestBody });
  assert.equal(result.status, 201, JSON.stringify(result.body));
  assert.equal(result.body.data.status, "pending");
  assert.equal(result.body.data.requesterEmail, donor.email);
  assert.equal(result.body.data.requesterName, donor.name);
  assert.equal(result.body.data.donorName, null);
  requestId = result.body.data.id;
});

// ── 5. Validation ──────────────────────────────────────────────────
test("invalid blood group and malformed date are rejected with 400", async () => {
  const badGroup = await call("/api/donations", {
    method: "POST",
    token: donor.token,
    body: { ...requestBody, bloodGroup: "Z+" },
  });
  assert.equal(badGroup.status, 400);

  const badDate = await call("/api/donations", {
    method: "POST",
    token: donor.token,
    body: { ...requestBody, donationDate: "25-12-2026" },
  });
  assert.equal(badDate.status, 400);
});

// ── 6. Public listing privacy ──────────────────────────────────────
test("public pending list shows requests but hides requester email and full address", async () => {
  const result = await call("/api/donations/pending");
  assert.equal(result.status, 200);
  assert.ok(result.body.data.some((item: any) => item.id === requestId));
  const item = result.body.data.find((entry: any) => entry.id === requestId);
  assert.equal(item.requesterEmail, undefined);
  assert.equal(item.fullAddress, undefined);
  assert.equal(item.status, "pending");
});

// ── 7. My requests / filters ───────────────────────────────────────
test("my requests supports status filtering and pagination metadata", async () => {
  const all = await call("/api/donations/my?page=1&limit=5", { token: donor.token });
  assert.equal(all.status, 200);
  assert.ok(all.body.data.length >= 1);
  assert.equal(all.body.meta.page, 1);
  assert.equal(all.body.meta.limit, 5);

  const filtered = await call("/api/donations/my?status=done", { token: donor.token });
  assert.equal(filtered.status, 200);
  assert.ok(filtered.body.data.every((item: any) => item.status === "done"));

  const emptyUser = await register("Empty User", "empty@test.com");
  const other = await call("/api/donations/my", { token: emptyUser.token });
  assert.equal(other.body.data.length, 0);
});

// ── 8. Details ─────────────────────────────────────────────────────
test("donation details require authentication", async () => {
  const anonymous = await call(`/api/donations/${requestId}`);
  assert.equal(anonymous.status, 401);

  const authed = await call(`/api/donations/${requestId}`, { token: donor.token });
  assert.equal(authed.status, 200);
  assert.equal(authed.body.data.hospitalName, requestBody.hospitalName);
});

// ── 9. Donate ──────────────────────────────────────────────────────
test("a second donor confirms help: pending becomes inprogress with donor info", async () => {
  helper = await register("Mehedi Hasan", "helper@test.com");
  const result = await call(`/api/donations/${requestId}/donate`, {
    method: "POST",
    token: helper.token,
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.data.status, "inprogress");
  assert.equal(result.body.data.donorEmail, helper.email);
  assert.equal(result.body.data.donorName, helper.name);
});

test("a second donation confirmation is rejected with 409", async () => {
  const result = await call(`/api/donations/${requestId}/donate`, {
    method: "POST",
    token: donor.token,
  });
  assert.equal(result.status, 409);
});

// ── 10. Status transitions ────────────────────────────────────────
test("owner can only complete/cancel an inprogress request", async () => {
  const invalid = await call(`/api/donations/${requestId}/status`, {
    method: "PATCH",
    token: donor.token,
    body: { status: "done" },
  });
  // Already inprogress, so this first one succeeds — then a repeat fails.
  assert.equal(invalid.status, 200);

  const repeat = await call(`/api/donations/${requestId}/status`, {
    method: "PATCH",
    token: donor.token,
    body: { status: "canceled" },
  });
  assert.equal(repeat.status, 400);
});

test("donor cannot change someone else's request status", async () => {
  const other = await call(`/api/donations/${requestId}/status`, {
    method: "PATCH",
    token: helper.token,
    body: { status: "canceled" },
  });
  assert.equal(other.status, 403);
});

// ── 11. Edit / delete permissions ─────────────────────────────────
test("non-owner donors cannot edit or delete a request", async () => {
  const edit = await call(`/api/donations/${requestId}`, {
    method: "PATCH",
    token: helper.token,
    body: { recipientName: "Hacked" },
  });
  assert.equal(edit.status, 403);

  const remove = await call(`/api/donations/${requestId}`, {
    method: "DELETE",
    token: helper.token,
  });
  assert.equal(remove.status, 403);
});

test("owner can edit their own request and invalid updates are rejected", async () => {
  const edit = await call(`/api/donations/${requestId}`, {
    method: "PATCH",
    token: donor.token,
    body: { recipientName: "Karim Ahmed" },
  });
  assert.equal(edit.status, 200);
  assert.equal(edit.body.data.recipientName, "Karim Ahmed");

  const empty = await call(`/api/donations/${requestId}`, {
    method: "PATCH",
    token: donor.token,
    body: {},
  });
  assert.equal(empty.status, 400);
});

// ── 12. Profile ────────────────────────────────────────────────────
test("profile update saves allowed fields but never the email", async () => {
  const result = await call("/api/users/me", {
    method: "PATCH",
    token: donor.token,
    body: { name: "Sakib A. Hossen", email: "hacked@test.com", role: "admin", district: "Chattogram" },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.data.name, "Sakib A. Hossen");
  assert.equal(result.body.data.email, donor.email);
  assert.equal(result.body.data.role, "donor");
  assert.equal(result.body.data.district, "Chattogram");
});

// ── 13. Search & contact & chat ────────────────────────────────────
test("public donor search matches blood group and location without exposing emails", async () => {
  const result = await call("/api/search", {
    method: "POST",
    body: { bloodGroup: "A+", district: "Chattogram", upazila: "Uttara" },
  });
  assert.equal(result.status, 200);
  assert.ok(result.body.data.some((item: any) => item.id === donor.id));
  assert.ok(result.body.data.every((item: any) => item.email === undefined));
});

test("contact form stores a message and chatbot returns a guided answer", async () => {
  const contact = await call("/api/contact", {
    method: "POST",
    body: { name: "Test Person", email: "person@test.com", message: "I would like to organize a blood drive." },
  });
  assert.equal(contact.status, 201);

  const chat = await call("/api/chat", { method: "POST", body: { message: "Who can donate blood?" } });
  assert.equal(chat.status, 200);
  assert.match(chat.body.data.answer.toLowerCase(), /consult a healthcare professional/i);
});

// ── 14. Funding ────────────────────────────────────────────────────
test("funding ledger requires authentication", async () => {
  const anonymous = await call("/api/funds");
  assert.equal(anonymous.status, 401);
  const authed = await call("/api/funds", { token: donor.token });
  assert.equal(authed.status, 200);
  assert.equal(Array.isArray(authed.body.data), true);
});

// ── 15. Admin & volunteer ──────────────────────────────────────────
test("admin promotes a volunteer and blocks/unblocks a user", async () => {
  admin = await register("Dr. Ayesha", "admin@test.com");
  // Assignment allows making an admin by editing the database directly.
  await usersCollection().updateOne({ email: admin.email }, { $set: { role: "admin" } });
  volunteer = await register("Tanvir Hasan", "volunteer@test.com");
  blockedUser = await register("Blocked Person", "blocked@test.com");

  const promote = await call(`/api/users/${volunteer.id}/role`, {
    method: "PATCH",
    token: admin.token,
    body: { role: "volunteer" },
  });
  assert.equal(promote.status, 200);
  assert.equal(promote.body.data.role, "volunteer");

  const block = await call(`/api/users/${blockedUser.id}/status`, {
    method: "PATCH",
    token: admin.token,
    body: { status: "blocked" },
  });
  assert.equal(block.status, 200);

  const blockedRequest = await call("/api/donations", {
    method: "POST",
    token: blockedUser.token,
    body: requestBody,
  });
  assert.equal(blockedRequest.status, 403);

  const unblock = await call(`/api/users/${blockedUser.id}/status`, {
    method: "PATCH",
    token: admin.token,
    body: { status: "active" },
  });
  assert.equal(unblock.status, 200);

  const users = await call("/api/users?status=active&page=1&limit=3", { token: admin.token });
  assert.equal(users.status, 200);
  assert.equal(users.body.meta.limit, 3);
  assert.ok(users.body.data.every((item: any) => item.status === "active"));
});

test("volunteer can see all requests and update status but cannot delete them", async () => {
  const extra = await call("/api/donations", { method: "POST", token: donor.token, body: requestBody });
  const id = extra.body.data.id;

  const all = await call("/api/donations/all?status=pending", { token: volunteer.token });
  assert.equal(all.status, 200);
  assert.ok(all.body.data.some((item: any) => item.id === id));

  const donate = await call(`/api/donations/${id}/donate`, { method: "POST", token: helper.token });
  assert.equal(donate.status, 200);

  const status = await call(`/api/donations/${id}/status`, {
    method: "PATCH",
    token: volunteer.token,
    body: { status: "done" },
  });
  assert.equal(status.status, 200);

  const remove = await call(`/api/donations/${id}`, { method: "DELETE", token: volunteer.token });
  assert.equal(remove.status, 403);
});

test("admin can delete any request", async () => {
  const extra = await call("/api/donations", { method: "POST", token: donor.token, body: requestBody });
  const result = await call(`/api/donations/${extra.body.data.id}`, {
    method: "DELETE",
    token: admin.token,
  });
  assert.equal(result.status, 200);
  const gone = await call(`/api/donations/${extra.body.data.id}`, { token: admin.token });
  assert.equal(gone.status, 404);
});

// ── 16. Dashboard stats ───────────────────────────────────────────
test("dashboard stats are role-aware and include chart data", async () => {
  const donorStats = await call("/api/dashboard/stats", { token: donor.token });
  assert.equal(donorStats.status, 200);
  assert.equal(donorStats.body.data.role, "donor");
  assert.equal(donorStats.body.data.welcomeName, "Sakib A. Hossen");
  assert.ok(Array.isArray(donorStats.body.data.monthlyRequests));

  const adminStats = await call("/api/dashboard/stats", { token: admin.token });
  assert.equal(adminStats.status, 200);
  assert.ok(adminStats.body.data.totalUsers >= 6);
  assert.ok(Array.isArray(adminStats.body.data.recent));
});

// ── 17. Fallbacks & CORS ───────────────────────────────────────────
test("unknown endpoints return 404 and CORS allows the configured client", async () => {
  const missing = await call("/api/does-not-exist");
  assert.equal(missing.status, 404);
  assert.equal(missing.body.success, false);

  const cors = await call("/api/health", { origin: "http://localhost:3000" });
  assert.equal(cors.headers.get("access-control-allow-origin"), "http://localhost:3000");
});
